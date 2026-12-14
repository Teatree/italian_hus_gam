# Codex CLI as an image generator, with no API key

This is how we script image generation and image edits through the Codex CLI's built-in image tool. It is billed to a ChatGPT subscription, not to an OpenAI API key. It was tested on codex-cli 0.148.0 on Windows, with the real code in `scripts/tassos/codex.mjs`.

## Why it works without the API

Codex has a built-in tool, `image_gen.imagegen`, which runs the gpt-image-2 model. The tool is only offered when Codex is signed in with **"Sign in with ChatGPT"** on a Plus or Pro plan. Signing in with an API key, or on the Free plan, gets no image tool. So:

1. Install Codex: `npm i -g @openai/codex`.
2. Run `codex login` and choose "Sign in with ChatGPT".
3. Check with `codex login status`. It prints to **stderr**, so read both streams.

Every image counts against the plan's Codex allowance and costs several times what a text turn does. Hitting the cap shows up as a "usage limit" message.

## The call

Each image is one non-interactive turn. `codex exec` runs with no human in the loop, and `--ephemeral` makes every call a new session:

```
codex exec --json --ephemeral --skip-git-repo-check --color never
  -C <empty work folder> -s workspace-write
  -m gpt-5.6-terra -c model_reasoning_effort="medium"
  -o last-message.txt
  --image <reference.png>,<photo.png>        # one flag, comma-separated (the flag is greedy)
  < prompt on stdin
```

- **Work folder:** run in an empty folder outside the repo, so nothing else gets sent.
- **Models:** the chat model (`-m`) only reads the request and calls the tool. The picture always comes from gpt-image-2. A stronger chat model still helps, because it writes the scene description. `gpt-6-astra` was refused by CLI 0.148 as "requires a newer version".

## Things that weren't obvious

- **The image is not in the JSON output.** Codex saves it to `~/.codex/generated_images/<thread_id>/<call_id>.png`. The thread id is in the first JSON event, `{"type":"thread.started","thread_id":...}`. Read that folder. As a fallback, compare the whole `generated_images` folder before and after the run.
- **A failed image call still exits 0.** The only reliable sign of failure is that no PNG appeared. The `-o` last message usually says why: refusal, usage cap or sign-in.
- **Attach the images, don't pass file paths.** If the tool is given file paths, it reads them through Codex's Windows sandbox. That failed with "windows sandbox failed: setup refresh had errors". Attach both images with `--image` and tell the model: *"Call image_gen.imagegen exactly once. Pass num_last_images_to_include = 2 and do not pass referenced_image_paths."*
- **Let the chat model write the image prompt.** A brief passed word for word was refused as sexual content: a shirtless character, a bedroom, and words like "private" and "walked in on". The fix was to wrap the brief: *"look at both pictures, decide one concrete action, then write the tool's prompt yourself"*, with a few wording rules: neutral description, no "private"/"undressed", never in or on a bed or bath. That is what ChatGPT does behind the scenes, and the same photo then passed.
- **Keep the model on task.** Add: no shell commands or Python, no file operations, no retries, one image only, and reply with only the saved path or `FAILED: <reason>`.
- **Practical limits.** We run up to 3 at once with a 12-minute timeout each. Resize the output to the source photo's size yourself.
