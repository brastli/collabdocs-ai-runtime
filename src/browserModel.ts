/// <reference types="vite/client" />
import { Wllama, type WllamaChatMessage } from "@wllama/wllama/esm/index.js";
import wasm from "@wllama/wllama/esm/single-thread/wllama.wasm?url";

const weights =
  "https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/9217f5db79a29953eb74d5343926648285ec7e67/qwen2.5-0.5b-instruct-q4_k_m.gguf";
let engine: Wllama | undefined;
let running = false;
export async function infer(
  messages: WllamaChatMessage[],
  status: (s: string) => void,
) {
  if (running) throw Error("Wait for the current generation to finish.");
  running = true;
  try {
    if (!engine) {
      if (
        !window.confirm(
          "Load Qwen 0.5B in this browser? First use downloads about 491 MB from Hugging Face. Use Wi-Fi and a device with enough memory.",
        )
      ) {
        throw Error("Model loading cancelled. Your document is unchanged.");
      }
      status("Loading model…");
      const client = new Wllama({ "single-thread/wllama.wasm": wasm });
      try {
        await client.loadModelFromUrl(weights, {
          n_ctx: 4096,
          n_batch: 128,
          n_threads: 1,
          progressCallback: ({ loaded, total }) =>
            status(
              "Loading model · " +
                Math.min(
                  100,
                  Math.round((100 * loaded) / (total || 491400032)),
                ) +
                "%",
            ),
        });
        engine = client;
      } catch (err) {
        await client.exit().catch(() => {});
        console.error("Browser model loading failed", err);
        throw Error(
          "Model could not load. Check available storage and access to Hugging Face, or use the local Docker version.",
        );
      }
    }
    status("Writing on this device…");
    const prompt = await engine.formatChat(messages, true);
    if ((await engine.tokenize(prompt, true)).length > 3700)
      throw Error(
        "This passage is too long for the browser model. Try a shorter selection.",
      );
    const proposal = (
      await engine.createChatCompletion(messages, {
        nPredict: 320,
        sampling: { temp: 0 },
      })
    ).trim();
    if (!proposal)
      throw Error(
        "The model returned an empty response. Try a shorter passage.",
      );
    return { proposal, model: "Qwen 0.5B · browser" };
  } finally {
    running = false;
    status("");
  }
}
