# AGENTS.md

## Project

**API Caffeine** is a desktop app for API integration and testing, built with Tauri v2, React and Rust.

Goal: make connecting, running, and validating API flows simple, fast, and reliable — with a focus on performance and a clean developer experience.

## Repository layout

| Path | What it is |
| ---- | ---------- |
| `src/` | React UI, TypeScript modules and Supabase access |
| `src-tauri/` | Rust: the Tauri shell (`src/`) and the core logic (`crates/core/`) |
| `supabase/` | Database: migrations, SQL tests, rollback scripts, seed |
| `scripts/`, `packaging/` | Token and release scripts, Arch Linux package |
| `docs/` | Product, architecture, data model, design and feature docs |
| `migration/` | Port history, and `fixtures/` that the TypeScript and Rust tests still read |

`flutter/`, if present, is the retired v2 app. It is ignored by Git and exists only on the maintainer's machine: never edit or delete it, and never run `git clean -X`.

## Architecture

Full details: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)

```
React UI ─► hooks / controllers ─► services ─► repositories ─► Supabase
         └► src/lib/ipc ─► Tauri commands ─► Rust core
```

- The app is a modular monolith. Each folder in `src/modules/` is an independent module.
- Other modules and `src/app-shell/` import only a module's public API file, `src/modules/<name>/<name>.ts`.
- No circular dependencies between modules. Move shared contracts to `src/lib/`, or connect the modules in `src/app-shell/wiring.ts`.
- Import direction: `app-shell → modules → components and store → lib`. Never import the other way.
- Components never call repositories, the Supabase client or `invoke` directly.
- Database queries live only in repository implementations. Services depend on the repository interface, not on the Supabase class.
- `invoke` is called only in `src/lib/ipc/`, through typed wrappers.
- Tauri commands stay thin: check input, call the core, convert the result. Logic goes in `src-tauri/crates/core/`, which must not depend on `tauri`.
- Create only the folders and files a module needs. An empty layer is noise.

### Frontend folders

```
src/
├── app-shell/                # application layout, router and wiring
│   └── <layout-part>/        # sidebar/, top-bar/, nav-rail/, status-bar/
│       ├── components/
│       ├── hooks/
│       └── services/
├── modules/<name>/           # business areas
├── components/               # app-wide common components
├── store/                    # global state shared across the app
├── lib/                      # shared code without UI
├── styles/, assets/, test/
└── main.tsx
```

- `src/store/` holds only state that no single module owns. State that belongs to a module lives in that module's `store/` folder.
- `src/components/` holds app-wide common components: checkbox, switch, buttons, inputs, dropdown, avatar and so on. They know nothing about modules. A component used by one module only stays in that module's `components/` folder.
- A common component with more than two files gets its own `kebab-case` folder, such as `src/components/dialog/`. Tests count as files. With one or two files it sits directly in `src/components/`.
- Each layout part keeps its own components, hooks and services in its folder under `src/app-shell/`.

### Module folders

```
src/modules/<name>/
├── <name>.ts       # public API, the only file at the module root
├── components/     # UI components of this module
├── screens/        # screens and the module's routes
├── hooks/          # custom React Hooks (use*)
├── constants/      # constants of this module
├── store/          # Zustand stores of this module
└── services/       # business logic and data access, if needed
```

- New modules use this structure. What goes in each folder: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#folders-in-a-module).
- The code has not moved yet: the existing modules are flat, the layout is still in `src/app/`, the common components are still in `src/lib/ui/`, and `src/store/` does not exist. Put new files in the right folder, but move existing files only when the task asks for it. Until `src/app/` and `src/lib/ui/` move, add layout files and common components there, next to the others.

## Core stack

| Concern | Choice |
| ------- | ------ |
| Desktop shell | Tauri v2; Windows, macOS, Linux |
| UI | React 19, TypeScript (strict), Vite |
| Styling | Tailwind CSS v4 on the tokens in `src/styles/` |
| Components | `src/components/` on top of `radix-ui`; icons from `lucide-react` |
| Server data | TanStack Query |
| Client state | Zustand |
| Routing | TanStack Router with in-memory history |
| Editors | CodeMirror 6 |
| Split panes | `react-resizable-panels` |
| Database and auth | Supabase through `@supabase/supabase-js`; schema in [docs/DATA_MODEL.md](docs/DATA_MODEL.md) |
| Logic and system access | Rust (edition 2024): `tokio`, `reqwest`, `serde`, `thiserror` |
| Types shared with the UI | `ts-rs`, generated into `src/lib/ipc/bindings/` |
| Device secrets | DPAPI on Windows, the system keyring on macOS and Linux |
| Tests | Vitest, Testing Library, `axe-core`; `cargo test`; pgTAP for SQL |
| Lint and format | `oxlint`; `cargo clippy`, `cargo fmt` |

Exact versions are in `package.json` and the `Cargo.toml` files. The package manager is npm (`package-lock.json`).

## Coding standards

- Match existing patterns before inventing new ones.
- Follow KISS, SOLID and clean code. Prefer readability over cleverness.
- Keep functions small and focused. Prefer composition over inheritance.
- Use meaningful names and avoid duplication.
- Avoid abstractions without a clear need.
- No drive-by refactors or unrelated file edits.

### TypeScript and React

- Keep `strict` clean. `any` is a lint error; parse unknown data at the boundary.
- Use function components with Hooks (`useState`, `useReducer`, `useEffect`, `useRef`, `useMemo`, `useCallback`), never class components.
- Extract shared stateful logic into custom `use*` Hooks in the module's `hooks/` folder.
- Call Hooks at the top level only: never in conditions, loops or nested functions.
- Give every `useEffect` an explicit dependency array, and a cleanup function when it subscribes, starts a timer or opens a resource.
- Avoid unnecessary memoization: use `useMemo` and `useCallback` only for a measured cost or a reference that must stay stable.
- Keep business logic out of components; it belongs in `services/`.
- Server data belongs in TanStack Query; do not copy it into a Zustand store.
- Keep one Zustand store per responsibility, in the module's `store/` folder, or in `src/store/` if no module owns it.
- `src/lib/ipc/bindings/` and `src/styles/tokens.css` are generated. Never edit them by hand.

### Rust

- Return `Result<_, Failure>` for expected failures. Do not `unwrap` or `expect` on user input, I/O or network results.
- Release builds use `panic = "abort"`, so a panic closes the app.
- Never hold a `std::sync::Mutex` guard across an `.await`.
- Long work must be async and cancellable (`CancellationToken`).
- Types that cross to the UI derive `serde` traits and `ts_rs::TS`.

## Naming

| Item | Convention | Example |
| ---- | ---------- | ------- |
| Module folders | `snake_case` | `mcp_lab/` |
| Folders in `app-shell/` and `components/` | `kebab-case` | `nav-rail/` |
| React components and their files | `PascalCase` | `SaveRequestDialog.tsx` |
| Other TypeScript files, variables, functions | `camelCase` | `saveFlow.ts` |
| Hooks | `use` prefix | `useCollections` |
| Types and classes | `PascalCase` | `CollectionService` |
| Rust files, functions, commands | `snake_case` | `send_request` |
| Rust types | `PascalCase` | `HttpRequestDraft` |

## Error handling

- Never silently swallow errors. Handle expected failures explicitly.
- The UI never sees a raw infrastructure error. Convert errors to `Failure`: `src/lib/failure.ts` in TypeScript, `failure.rs` in Rust.
- Repositories and IPC wrappers return `Result<T>` (`src/lib/ipc/result.ts`) for operations that can fail.
- Wrap Supabase calls in `guard` and `must` (`src/lib/supabase/guard.ts`).

## Tauri rules

- To add a command, follow the [checklist](docs/ARCHITECTURE.md#adding-a-tauri-command). A command missing from `build.rs` or the capability file cannot be called.
- Grant the webview only what it needs. It has no general file system, shell or HTTP permission; add a narrow command instead.
- Do not loosen the CSP in `tauri.conf.json` without a clear reason.
- User API requests and MCP traffic go through Rust, never through `fetch` in the webview.
- Secret values stay on the device, in the Rust secret store. Never log them or send them to Supabase.

## UI rules

**Read [docs/design/ui-guidelines.md](docs/design/ui-guidelines.md) before any UI change.** It covers principles, tokens, which shared component to use, interaction rules and the accessibility checklist.

- Reuse the common components (`src/components/`, today `src/lib/ui/`) before writing a new one.
- Use the token names, never hex values or Tailwind palette colours. The tokens win over the Stitch designs.
- Dark is the primary theme; light must also work. Keep WCAG 2.2 AA in both.
- The brand colour is orange `#FF6A00`; primary is `#FF6A00` in dark and `#B84D00` in light.
- Fonts are bundled: Google Sans Flex for headlines, Inter for UI text, JetBrains Mono for URLs and code.
- Keyboard hints always say `Ctrl`, never `⌘` or `^`.
- Labels, chips, tabs and status text stay on one line; use an ellipsis instead of wrapping.

## Supabase rules

- Schema changes go through `supabase/migrations/` only; never edit tables by hand in the dashboard.
- Every table has Row Level Security enabled, with policies scoped to the user's organization.
- The app uses only the anon key; never put the service-role key in the app.
- The URL and anon key come from `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in `.env.local`; never hard-code them.

## Testing

- Write unit tests for business logic and component tests for important UI.
- TypeScript tests sit next to the code as `*.test.ts(x)`; shared fakes are in `src/test/`.
- Rust unit tests sit in the module; tests against real servers and processes are in `src-tauri/crates/core/tests/`.
- Mock external dependencies. Use the `set…ForTests` functions in `instance.ts` to replace a repository.
- Test new RLS policies and SQL functions in `supabase/tests/`.

## Development workflow

### Branches

Create a new branch before you change files for a fix, an improvement or a new feature. Never do this work directly on `main`.

| Work | Branch name |
| ---- | ----------- |
| New feature | `feat/<short-name>` |
| Bug fix | `fix/<short-name>` |
| Improvement, refactor or docs | `improvements/<short-name>` |

- Start from an up-to-date `main`, and use one branch per task.
- If you are already on the branch for this task, stay on it.
- Keep uncommitted changes you did not make: carry them over untouched and leave them out of your commits.

### Steps

Before implementing a feature:

1. Inspect the existing structure and the related architecture.
2. Identify the affected modules, and whether the logic belongs in Rust or TypeScript.
3. Follow existing patterns and avoid unrelated modifications.

After implementation:

1. Run the checks below for every side you changed.
2. Fix the issues you introduced.
3. Summarize the changes, and say what you did not check.

## Restrictions

- Do not introduce new dependencies without justification.
- Do not modify unrelated files or refactor unrelated code.
- Do not duplicate existing functionality.
- Do not bypass module boundaries.
- Do not push a `v*` tag without the maintainer's explicit yes: it publishes a release to all installed apps.

## Commands

From the repo root:

- Install dependencies: `npm ci`
- Run the app: `npx tauri dev` (copy `.env.example` to `.env.local` first)
- Checks: `npm run typecheck`, `npm run lint`, `npm test`
- Build the UI only: `npm run build`
- Build installers: `npx tauri build` (add `--no-sign` without the update signing key)

From `src-tauri/`:

- Format: `cargo fmt --all --check`
- Lint: `cargo clippy --workspace --all-targets -- -D warnings`
- Test, and regenerate the TypeScript bindings: `cargo test --workspace`

Clippy and the tests build the Tauri shell, which embeds `dist/`: run `npm run build` once first.

Supabase, from the repo root:

- Local stack: `supabase start` / `supabase stop`
- New migration: `supabase migration new <name>`
- Apply migrations locally: `supabase db reset` (erases local data, then runs migrations and `seed.sql`)
- SQL tests: `supabase test db`
- Push migrations to the remote project: `supabase db push` (only when the maintainer asks)

Integration tests (`*.integration.test.ts`) are skipped unless `SUPABASE_URL` and `SUPABASE_ANON_KEY` are set in the environment. Use the local stack's values from `supabase status`, never a hosted project.
