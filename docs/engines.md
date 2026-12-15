# Local engines

Both are optional. MeeAi never downloads them. Point Engines > Brain / Voice at programs and models you already have.

* **Brain**: `llama-server.exe` from llama.cpp with any instruct GGUF (3 to 8 billion parameters is practical). Arguments example: `-m C:\models\qwen2.5-3b-instruct-q4.gguf -c 4096`. MeeAi adds `--host 127.0.0.1 --port <port>`.
* **Voice**: `whisper-server.exe` from whisper.cpp with a `small.en` or larger model. Arguments example: `-m C:\models\ggml-small.en.bin`.

Only programs named `llama-server`, `whisper-server` or `server` can be started from the app, and only on 127.0.0.1.

Where local is weaker than a cloud product: planning quality on long or vague requests, accuracy of speech in noise, and no visual understanding of charts or pictures.
