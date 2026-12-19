# UNCHAT

Ask a question and get an interface you can use. UNCHAT keeps short answers and controls in chat. Larger results open on a live board where you can explore the data, change the interface and share the result.

## What you can do

- **Query your files.** Upload multiple CSVs, ask questions across them and turn a result into a dashboard. Edit a source table and refresh the linked views.
- **Read and organize documents.** Work across PDFs, slides, documents and web pages. Group related sources in folders and ask for a summary or a structured reading guide.
- **Explore live results.** The agent can search a catalog of tools, combine read-only Monid lookups and present results as maps, comparisons, video lists and other interactive views. Available tools depend on the connected providers.
- **Build an app in chat.** Describe what you want. The agent writes OpenUI using primitives, state and actions. The backend validates the program and runs interaction checks. Ask for changes in the same conversation.
- **Choose a design system and share a board.** Pick a built-in theme or create one. A published link lets other people view a board without signing in.

## Run locally

Use Node.js 24, npm and a PostgreSQL database with the pgvector extension available. The database role must be able to initialize the schema. If needed, have the database administrator enable the vector extension first.

From the repository root, install both packages and generate the OpenUI contract and server-side interaction tester.

```sh
npm ci --prefix backend
npm ci --prefix frontend
npm run gen:openui --prefix frontend
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env.local
```

Keep private configuration in `backend/.env`. The frontend only needs the public API address.

| Setting | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string |
| `JWT_SECRET` | Session signing secret. Generate a unique value with `openssl rand -hex 32` |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google OAuth web client for sign-in |
| `ANTHROPIC_API_KEY` | Agent, document analysis and app generation |
| `GEMINI_API_KEY` | Embeddings, web search and Gemini features |
| `MONID_API_KEY` | Structured live lookups through Monid |
| `GOOGLE_PLACES_API_KEY`, `YOUTUBE_API_KEY` | Optional provider lookups and place photos |

Register `http://localhost:4001/api/auth/google/callback` as the local OAuth redirect URI. Check the model names in [the backend settings](backend/.env.example) against your account's access. Each provider bills its own usage.

Run these commands in separate terminals.

```sh
npm run dev --prefix backend
```

```sh
npm run dev --prefix frontend
```

Open [UNCHAT](http://localhost:3000) and sign in. The API initializes its database schema and built-in themes on startup. [Health check](http://localhost:4001/api/health) verifies database connectivity.

## Starter apps

The [backend catalog](backend/src/seeds/starterApps) supplies 15 OpenUI programs to every signed-in account. Open **Apps** or type an exact request such as **Build Groovebox**. Each open creates a private copy with its own chat and board. The shared catalog stays unchanged, and restarts do not duplicate user data. No separate database import is needed.

| Category | Apps |
| --- | --- |
| Create | Groovebox, Diagram Maker, Brainstorm |
| Learn and calculate | Calculator, Graphing Calculator, Flashcards |
| Plan | Focus Timer, Split Bills |
| Discover | Video Hub, Lilac Market, Lilac Weather, Paprika Eats |
| Play | Chess, Tic Tac Toe, Sudoku |

The discovery apps start with search controls and fetch results on demand. Specific requests and follow-up edits go through the agent.

## Verify and deploy

```sh
npm test --prefix backend
npm run build --prefix frontend
```

Regenerate OpenUI after changes to the component library. Run the generation step before testing or packaging the API, and include the generated `backend/src/generated/robot-library.mjs` in the server build. This bundle is excluded from Git.

Set `NODE_ENV=production`, configure HTTPS origins, update the OAuth redirect URI and set `NEXT_PUBLIC_API_URL` before building the frontend. Provide persistent storage for `backend/uploads` and `backend/data`. Start the API and frontend with `npm start --prefix backend` and `npm start --prefix frontend`. See [deployment and privacy notes](SECURITY.md).
