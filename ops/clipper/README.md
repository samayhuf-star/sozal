# Clip engine (OpenShorts) for Sozal

Sozal's **Clips** menu sends a long video link to OpenShorts, which transcribes it,
picks the strongest moments, reframes to 9:16 with captions, and returns the clips.

## Start it (on the VM that runs Sozal)

    cd ops/clipper
    git clone --depth 1 https://github.com/mutonby/openshorts
    export GEMINI_API_KEY=...        # free key from Google AI Studio, used to choose moments
    docker compose up -d --build

Then set `CLIPPER_URL=http://127.0.0.1:8000` (and optionally `GEMINI_API_KEY`) in Sozal's
environment, run `pnpm exec prisma migrate deploy`, and restart Sozal.

The engine listens on localhost only. Sozal streams clip previews through
`/api/clips/...` so signed-in members can watch them without exposing the engine.
