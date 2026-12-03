// What to do when the local AI server (Ollama) doesn't do its job: one short explanation and
// the exact commands to run on the server, per kind of failure. Used by the translator, the
// autofill and Casa Bot, so every tool gives the same advice.
//
// The server is the home AI box (Ubuntu, 192.168.137.54). Ollama there answers on port 11434.

export const AI_SERVER_HOST = '192.168.137.54';

// An error from talking to Ollama, with a `kind` that picks the advice:
//   unreachable  nothing answered (server off, Ollama stopped, or only listening locally)
//   timeout      it answered too slowly (model still loading, or the GPU busy with ComfyUI)
//   no-model     Ollama is up but doesn't have the model
//   http         Ollama answered with another error
//   bad-output   the model answered, but not in the shape asked for
export class AiServerError extends Error {
  constructor(kind, message) {
    super(message);
    this.kind = kind;
  }
}

// Turn whatever fetch threw or answered into an AiServerError.
export async function classify({ error, res, url }) {
  if (error) {
    if (error.name === 'AbortError' || error.name === 'TimeoutError') {
      return new AiServerError('timeout', `the AI server at ${url} took too long to answer`);
    }
    return new AiServerError('unreachable', `nothing answered at ${url} (${error.cause?.code || error.message})`);
  }
  const text = await res.text().catch(() => '');
  if (res.status === 404 && /model/i.test(text)) {
    return new AiServerError('no-model', `Ollama at ${url} does not have the model: ${text.slice(0, 160)}`);
  }
  return new AiServerError('http', `Ollama at ${url} answered ${res.status}: ${text.slice(0, 160)}`);
}

// The advice, as lines ready to print. `url` and `model` are what the tool was using; `onServer`
// is true for Casa Bot, which runs on the server itself (so no ssh step).
export function aiServerHelp(kind, { url, model, onServer = false } = {}) {
  const login = onServer ? [] : [`  ssh ${AI_SERVER_HOST}`];
  const find = [
    '  # find how Ollama runs there (a user service or a system service):',
    "  systemctl --user list-units --all '*ollama*'",
    "  systemctl list-units --all '*ollama*'",
  ];
  const tail = ['', 'Then run the same .bat (or command) again. Nothing is lost: only the missing lines get done.'];
  switch (kind) {
    case 'unreachable':
      return [
        `The AI server did not answer at ${url}.`,
        'If the server is off or asleep, turn it on first. Otherwise, on the AI server:',
        ...login,
        ...find,
        '  systemctl --user restart <the service shown>      # or: sudo systemctl restart <it>',
        '  curl http://localhost:11434/api/version           # should print {"version":"..."}',
        ...(onServer
          ? []
          : [
              '',
              'If that curl works on the server but this PC still gets no answer, Ollama is only',
              'listening on the server itself. Make it listen on the network, then restart it:',
              '  systemctl --user edit <the service>     # add these two lines, save:',
              '    [Service]',
              '    Environment=OLLAMA_HOST=0.0.0.0:11434',
              '  systemctl --user restart <the service>',
            ]),
        ...tail,
      ];
    case 'timeout':
      return [
        `The AI server answered too slowly (${url}).`,
        'Usually the model is still loading, or the GPU is full because ComfyUI or another',
        'model is using it. On the AI server:',
        ...login,
        '  ollama ps                     # what is loaded right now',
        '  ollama stop <other model>     # free the GPU if something else is loaded',
        '  rocm-smi                      # how much of the 32 GB card is in use',
        `  ollama run ${model} "hi"      # load the model once; wait for the reply, then Ctrl+D`,
        ...tail,
      ];
    case 'no-model':
      return [
        `Ollama is running, but it does not have the model ${model}.`,
        'On the AI server:',
        ...login,
        '  ollama list                   # the models it has',
        `  ollama pull ${model}`,
        'Or use one it already has, by setting GMC_TRANSLATE_MODEL (translator) or',
        'OLLAMA_MODEL in bot/.env (Casa Bot) to a name from `ollama list`.',
        ...tail,
      ];
    case 'bad-output':
      return [
        'The model answered, but not in the shape asked for (it sometimes miscounts the lines).',
        'Just run it again. If it keeps happening, on the AI server check it is the right model:',
        ...login,
        '  ollama list',
        ...tail,
      ];
    default:
      return [
        `Ollama gave an error (${url}). On the AI server, look at its recent log:`,
        ...login,
        ...find,
        '  journalctl --user -u <the service> -n 50     # or: sudo journalctl -u <it> -n 50',
        '  ollama ps',
        ...tail,
      ];
  }
}

export function printAiServerHelp(kind, opts, log = console.log) {
  log('');
  log('  ── What to do on the AI server ─────────────────────────────────────────');
  for (const line of aiServerHelp(kind, opts)) log(`  ${line}`);
  log('');
}
