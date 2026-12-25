# AI dashboard

Every AI plan, API key, tool and dollar on one page. It runs on your own computer, saves to one SQLite file, and has no account or server.

## Start it

You need `blood` and `curl`.

```sh
cd examples/ai-dashboard
blood run -- --demo     # look around with made-up data; saves nothing
blood run               # your own dashboard
```

Then open <http://127.0.0.1:4747>. Use `--port` to pick another port. To keep a program you can start without Blood, run `blood build -o ai-dashboard`.

## What it tracks

Add plans, keys, tools, projects and one-off charges with the **Add** buttons. These sources fill in by themselves:

| Source | What you get | What it needs |
|---|---|---|
| Claude Code | Tokens by model | Nothing. Reads `~/.claude`, or `CLAUDE_CONFIG_DIR` |
| Codex | Tokens by model | Nothing. Reads `~/.codex`, or `CODEX_HOME` |
| Claude Console | Cost, tokens, list of API keys | `ANTHROPIC_ADMIN_KEY` |
| OpenAI Platform | Cost, tokens, list of API keys | `OPENAI_ADMIN_KEY` |
| OpenRouter | Cost, tokens, credits, list of API keys | `OPENROUTER_MANAGEMENT_KEY` |
| DeepSeek | Balance | `DEEPSEEK_API_KEY` |
| ElevenLabs | Characters used and left | `ELEVENLABS_API_KEY` |

Set a variable in the terminal before you start the dashboard. The page syncs when you open it if the last sync is over an hour old. It also points out API keys it finds in other common variables, such as `GEMINI_API_KEY`, so you can track them.

Consumer plans such as Claude Pro or ChatGPT Plus have no billing API, so add those by hand once. Renewal dates roll forward on their own.

## How your keys are handled

- A key is read from the environment when a sync runs. It is never saved, shown or logged. The dashboard keeps at most the last 4 characters, or the masked form a provider sends.
- Forms refuse text that looks like a whole key.
- Provider requests go through the system's `curl`, because Blood's own TLS is unaudited. The key reaches `curl` on stdin, so it doesn't appear in the process list.
- The page answers only on `127.0.0.1`, and refuses requests that other websites aim at it. Anyone who can use your account on this computer can open it.
- An admin key can do more than read usage. Make one just for this, and delete it if you stop.

The file is `~/.ai-dashboard/dashboard.db`. Set `AI_DASHBOARD_HOME` to move it.

## Limits

- Claude Code and Codex tokens have no price, because a plan may already cover them. If Claude Code uses an API key, the same tokens also show under Claude Console.
- Provider reports go back 30 days on the first sync. After that, history builds up.
- Amounts are in US dollars. Balances keep the provider's currency.
- OpenAI token counts cover text models. Costs cover everything.
- The provider readers follow each provider's published format and are tested on sample replies, not on live accounts.

## Test it

```sh
blood test
```

The tests need no network, key or files.
