// REQ-732 (owner, Dec 4): every AI feature uses the server's own model (Ollama in carmacars-llm, whisper.cpp in
// carmacars-stt) and nothing else: Workers AI is no longer paid, there is no Claude key, and Gemini is not asked. The
// builders of each integration (llm, vision, transcribe, the staff assistant) and the listing photos read this.
export const SERVER_MODEL_ONLY = true;
