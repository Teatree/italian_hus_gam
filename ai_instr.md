
# Garry's AI server: a brief for an AI coding agent

A Linux box on the home network that runs local AI models. You reach it over SSH and HTTP. It is shared by several
projects and by background services, so treat it as someone else's machine: look first, change little.

## Hardware (stable facts)

- Ubuntu 24.04, Intel i7-6700K (4 cores / 8 threads), **47 GB RAM**, one 915 GB disk.
- GPU 1: **AMD Radeon AI PRO R9700, 32 GB, ROCm (no CUDA)**. The main card for ComfyUI.
- GPU 2: NVIDIA GTX 1070, 8 GB, CUDA. Runs a second ComfyUI and a small Ollama.
- On 24/7 and does not sleep. cron and systemd user timers both work (linger is on), and every AI app is a systemd
  user service.

## How to reach it

| What                                         | Where                                                                                              |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| SSH                                          | `ssh -i ~/.ssh/id_ed25519_ai_server teatree@192.168.137.54`                                      |
| ComfyUI (AMD)                                | `http://192.168.137.54:8188`                                                                     |
| ComfyUI (GTX 1070)                           | `http://192.168.137.54:8189`                                                                     |
| Ollama                                       | `http://192.168.137.54:11434` (a second, GTX 1070 copy on `127.0.0.1:11435`, server-side only) |
| Open WebUI                                   | `http://192.168.137.54:3000`                                                                     |
| Unsloth Studio (llama.cpp, whisper.cpp, TTS) | `http://192.168.137.54:8888` when its service runs                                               |

Files on the server: ComfyUI in `~/ai/ComfyUI` (models in `models/`, outputs in `output/`), GGUF models in
`~/ai/models/llm` and `~/.unsloth/models`, service scripts in `~/ai/services`.

## See what is there now (never trust a list in a prompt)

Run this from the PC (it needs the SSH key; read-only, about 5 seconds). It prints the hardware, the GPUs' memory in
use, running services, open ports, the ComfyUI queue and every installed model with its size:

```
bash D:/_projects/88fits/tools/ai_server_inventory.sh
```

For ComfyUI alone: `curl -s http://192.168.137.54:8188/object_info` (every node and the model files each loader
offers) and `/queue` (what is running). For Ollama alone: `curl -s http://192.168.137.54:11434/api/tags`.

## How to use it

- **ComfyUI**: build the graph in API format, `POST /prompt` with `{"prompt": graph, "client_id": ...}`, follow
  progress on the `/ws` websocket or poll `GET /history/<prompt_id>`, fetch results with `GET /view?filename=...`.
  Send input pictures with `POST /upload/image`. A working client to copy from: `tools/comfy.py` in the 88fits repo.
- **Ollama**: `POST /api/generate` or `/api/chat` with a model name from `/api/tags`; `/api/embed` for embeddings.
- **Long jobs**: run them on the server as a systemd user unit or under `nohup`, not over a live SSH session.

## Rules

1. **One GPU job at a time.** The AMD card is shared. If your project has a lock (88fits: `python tools/locks.py`,
   lock `comfy`), take it; otherwise check `/queue` is empty before you send work.
2. **RAM is the real limit, not VRAM.** Two 14B video models plus a text encoder do not fit at once; ComfyUI swaps
   them, so a first run is slow. Flux.2 dev has filled the RAM and hung the queue: run at most one big model family
   per job, and if a queue stalls, restart only the service (`systemctl --user restart ai-comfyui.service`).
3. **Never clear the whole ComfyUI queue** to cancel your job (it kills other people's). Interrupt your own prompt.
   A client timeout does not stop a job on the server.
4. **Do not delete, move or download models, change venvs, or restart other services** without asking the owner.
   Disk is limited (check free space in the inventory first). New Python packages go in their own venv.
5. **The AMD card is ROCm.** CUDA-only code and custom nodes that need CUDA will not run on it; prefer ComfyUI's
   built-in nodes. Use the GTX 1070 (port 8189 / 11435) only for small models.
6. Nothing secret belongs in a prompt, a log or a commit: no keys, no tokens.
