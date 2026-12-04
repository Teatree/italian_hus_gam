
# Handover: generating art with Codex (and the other subscriptions)

What the skate-hero project (2D skaters rigged in Spine, Nov 2026) learned about making art with subscription
models and local ones, written for use in another project.

**Read this first: what is proven and what is not.** In skate-hero, Codex was used only as an independent
*checker* that looks at pictures. It never generated an image. All the art came from Flux.2 Klein, run locally in
ComfyUI. So each section below is marked:

- **[tested]**: done in skate-hero, works as written.
- **[upstream]**: how the spine-hero skill (github.com/enoch3712/spine-hero-skill) says its author did it. It is
  not tested here. That repo has no licence: read it for ideas, do not copy its code or text.
- **[untested]**: researched or reasoned out, never run. Do a one-image smoke test before relying on it.

---

## 1. Which subscription can paint, and how a script reaches it

| Tool                                               | Paints?                               | Script-callable?              | Notes                                                                                                                                                                           |
| -------------------------------------------------- | ------------------------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Codex CLI** (ChatGPT Plus/Pro)             | Yes, a built-in image generation tool | **Yes**: `codex exec` | The only subscription painter a script can drive. On codex-cli 0.148.0, `codex features list` shows `image_generation  stable  true` [tested: the flag only, no image made] |
| **Google Flow / Gemini app** (Google AI Pro) | Yes (Nano Banana)                     | No: browser only              | You click, or an agent drives your signed-in Chrome, one approval per image. Monthly credits                                                                                    |
| **Claude** (Max)                             | No                                    |                               | Claude writes code and judges pictures; it does not make images                                                                                                                 |
| **Venice**                                   | Yes                                   | Yes, a real paid API          | Pay per image past a small monthly allowance: off unless a budget is named                                                                                                      |
| **Local Flux.2 Klein 9B** (ComfyUI)          | Yes                                   | Yes                           | Free, seedable, about 25 s a still once warm on a 32 GB card. What skate-hero used [tested]                                                                                     |

Rules that come with subscriptions [researched]:

- A subscription gives no API key. Use each vendor's own tool (the Codex CLI, the Flow page). Never lift a login
  token into another program.
- Image generation uses the Codex allowance several times faster than text (OpenAI's pricing page said 3 to 5x
  at the time). The 5-hour and weekly limits are shared with all other Codex use, so budget images
  against everything else Codex does in the project.
- Nothing is pinned: no seeds, and the model behind the tool can change without notice. Record the CLI version and
  model name with every image.

## 2. Calling Codex from a script [tested, for the checker]

This is the exact shape that worked for skate-hero's checker (`skatehero/check.py`). The prompt goes on stdin;
pictures go in with `-i`.

```python
cmd = ["codex", "exec",
       "-m", MODEL,                 # always name the model: the machine's default may be the costliest one
       "-s", "read-only",           # the checker edits nothing (an image job will need to write: see section 3)
       "-C", out_dir,               # run inside an empty folder of its own; give every path absolute
       "--skip-git-repo-check", "--ephemeral",
       "--ignore-user-config",      # the user's own Codex settings and MCP servers play no part
       "--color", "never",
       "--output-schema", schema_json, "-o", result_json]   # a fixed JSON shape for the answer
for img in images:
    cmd += ["-i", img]
p = subprocess.run(cmd, input=prompt, capture_output=True, text=True, encoding="utf-8",
                   errors="replace", timeout=900)
```

Lessons:

- **Pick the model by name, from the catalog.** `codex debug models` prints the account's catalog as JSON (the
  slugs; some are hidden from the picker but still callable). The plan's research named models that were not in
  the catalog by the time the code ran. Read the list, do not trust a doc.
- **Write a `--dry` mode** that writes the prompt and prints the command without calling anything. It costs
  nothing and catches most mistakes.
- **Keep the prompt and the pictures in the run folder** (`prompt.md`, the images, the log). You will want to know
  later exactly what was sent.
- **Log the exit code and stderr tail.** A capped account or a dropped login shows up only there.
- **Say what goes to OpenAI** in the tool's docstring: the prompt and the pictures, nothing about the user, no path
  outside the run folder.

## 3. Generating an image with Codex [untested: smoke-test first]

The likely shape, built on section 2. Verify each step with one image before writing a pipeline around it:

```
codex exec -m <model> -s workspace-write -C <empty out folder> --skip-git-repo-check --ephemeral \
  --ignore-user-config -i <style_anchor.png> -i <character.png> -i <pose_reference.png>  < prompt.md
```

with a prompt that says, in plain words:

1. use the image generation tool, and make exactly one picture;
2. what each attached picture is for ("picture 1 is the style: line weight, colours, shading; picture 2 is the
   character: face, clothes, colours; picture 3 is the pose: match its joints exactly");
3. the background: one flat colour, named (flat green or flat grey), no floor, no shadow, no text;
4. what to leave out, explicitly: logos and brand marks, extra people, the board or prop if it is separate gear;
5. where to save it: a file name inside the out folder.

The smoke test answers:

- Does `-s workspace-write` let it save the file, and where does the image actually land?
- How long does one image take?
- How much of the 5-hour allowance did one image use? Check your usage page before and after.
- Does it hold the attached character's face and clothes, and the pose picture's joints?

Write the answers into the new project's notes.

## 4. How spine-hero used its image models [upstream]

The skill starts from **one finished painting of the hero** supplied by a person. It never asks a model to invent
the hero. The image model paints only what that painting never showed:

- **Hidden parts:** the far arm, the far leg, cloth behind a shield. Painted as a sheet of that one limb in 2 or 3
  poses, then each drawing bound in its own pose. A darkened copy of the near limb reads at once as a clone.
- **Swappable gear** (weapons, shields), each piece painted alone on a flat colour, keyed off, then scaled and
  placed by code.
- **Redraws of the figure without whatever was in front**, to fill what a cut leaves behind.
- **For fast moves, sheets of whole-figure key poses** without the gear.
- **Always with the hero's own painting attached as the style reference.** The image model must never recolour
  the whole figure or be asked to "finish" it.

It used the Codex CLI's image tool for most of these, and Nano Banana in Google Flow for one far-leg sheet.

## 5. What making art for a rig taught (any model) [tested]

These held for Klein in skate-hero and should hold for Codex or Nano Banana too.

**Before painting**

- **Code before models.** Cutting parts, filling hidden cloth, board frames, palette snapping, wheel spin: all
  code. A model paints only what code cannot.
- **Look at the parts before asking for a painting.** We nearly ordered "a second arm pose" because a side-view
  arm "could not swing". The real cause was the cutter giving the sleeve to the torso, and it was fixed in code.
  Render a parts map (each part a colour over the painting) first.

**The pose you ask for**

- **Paint on a mannequin, never from words alone.** Draw a plain grey figure in the exact pose and proportions
  the rig needs, with the same joints for every character, and give it to the model as the pose reference.
  Characters painted from words drift in proportions and joint placement, and the rig then fits none of them.
- **Paint the pose the rig needs, not a natural one.** Bo's side painting was a walking pose with the back heel up.
  On the board, that foot stood on its toe in every frame, and fixing it touched every move built on that
  painting. Ask for both feet flat, arms a little away from the body, nothing crossing anything.
- **Three references worked for Klein:** style anchor, the character's front painting, the pose mannequin. Say what
  each one is for.

**Picking and keeping**

- **Candidates go on one lettered sheet** (A-1 ... A-6), the same request under several seeds or runs. The human
  answers by name. Never pick alone for them.
- **Look at full size before calling anything good.** Count hands and fingers on every figure. Look for brand
  marks on shoes and decks: models add them even when told not to.
- **Flat background, then key it off by code.** Choose a colour absent from the character (flat green or flat
  grey).
- **Snap to the character's palette afterwards.** A redraw drifts off-model in line weight and colour; snapping
  to the character's own palette fixes most of it.
- **Cache every picture by a key** (the prompt, the references' hashes, the seed or the run) and keep it. A
  painting that becomes a source is copied next to the character with its recipe (prompt, references, model,
  date), because caches are not in git.

## 6. Running it safely and cheaply [tested]

- **State the budget before a large job:** images, tokens, credits. Cloud API spend stays $0 unless the human
  names a figure. Venice and API keys are off by default.
- **Never open `.env` or key files, and never print a secret.** Report environment variables by name only. Tell any
  helper agent the same, in those words. (Do not open `~/.codex/auth.json` either.)
- **If `ANTHROPIC_API_KEY` is set**, a scripted `claude -p` bills the API instead of the plan: start it with the
  variable removed.
- **One GPU job per card, behind a lock**, when local models are in the mix.
- **Agents never commit.** The orchestrator checks the result (tests, its own look at full size) and commits.

## 7. Suggested first step in the new project

Run one fair comparison before choosing a painter:

1. Pick one picture you need (say a character in its rig pose).
2. Make it with Codex's image tool (3 to 6 images), with Nano Banana in Flow (about 6), and with Klein (6 seeds),
   all from the same three references.
3. Put the results on one lettered sheet, at full size, and have the human pick.
4. Record time, allowance used and the hits.

Then decide: Codex for the hard pieces (new poses, hidden limbs, likeness), Klein for volume and repeatable
variations.
