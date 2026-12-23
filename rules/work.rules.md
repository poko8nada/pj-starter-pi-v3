# Work rules

Follow these rules when performing the work. Implementations that do not adhere to them will not be accepted.

## Structure

### Modules

- A Module is an implementation unit with its own responsibility and public entry point. A Feature describes a user's goal, not a directory.
- Use the Capabilities in `DEFINITION.md` as a guide to Module size, not a one-to-one mapping. A Module can serve several Capabilities, and several Modules can provide one Capability. A directory for an internal step does not make a new Module.
- Put the Module's `index` at its root. If the Module has 10 files or fewer, including tests, keep them flat there. Otherwise, group files into directories by concern.

### Placement

- Keep a Module's own work inside that Module. For an independent responsibility, follow the project's layout. If the project has not decided where it belongs, **ask the owner, or make a suggestion.**
- Do not create a shared directory or move a part into its last consumer based on consumer count alone. Remove unused parts.

### Test files and support

| File                                         | Placement                                             |
| -------------------------------------------- | ----------------------------------------------------- |
| Unit test                                    | Beside the file it tests                              |
| Integration test for one Module's I/O        | Module root (`index.test.ts`, etc.)                   |
| Integration test across Modules              | Nearest common parent, even if it is the project root |
| Support for one test file                    | Beside that test file                                 |
| Support for several test files in one Module | Module root                                           |
| Support for several Modules in one area      | `test-support/` under their nearest common parent     |
| Support across areas                         | The project's shared test support location            |

- Use the project's own area boundaries. If the project has not defined them, follow **Placement** rather than treating each Module or directory as an area.
- Place fixtures, doubles and helpers by actual use, including doubles for the OS or host. Create a shared test directory only when needed.
- Name every dedicated test support file `<name>.fixture.ts`, including helpers that are not doubles.

## Responsibility

### What belongs to a Module

- Would removing the Module leave no reason to keep the operation? Does the operation require that Module's specific rules? Either makes it internal to the Module.
- When adding an operation on something a Module already manages, add it to that Module.

### What stands on its own

A supporting Module need not provide a user-visible Capability of its own.
Treat it as independent, regardless of consumer count, if you can answer both questions concretely:

1. What rule or purpose remains if a particular caller goes away?
2. What operation can it provide without knowing the caller's internals?

### Public operations

- Check what the entry point exposes, not just the import path. Do not re-export internals that force callers to reconstruct the Module's operations.
- The Module that owns the data handles storage paths, formats, validation, reads and updates. Callers decide what to do with the result and when.
- When a Module manages an external tool, it builds arguments, interprets exit codes and validates and parses output. Callers supply the goal and conditions and receive validated results.

### Reuse and extraction

1. Before adding code or fixing duplication or hardcoding, search Modules and shared parts **by behavior, not just by name**.
2. Reuse an operation if its behavior and assumptions fit. If the responsible Module lacks the operation, add it there. Sharing a constant alone does not fix duplicated knowledge of the procedure.
3. Extract code to remove duplication only when several Modules need the same rule or contract and should change together. Similarity alone is not enough.

## Dependencies

### Imports and direction

- Use another Module only through its root `index`. Within a Module, internal files may import each other directly.
- Do not introduce dependency cycles.

### Injection and composition

- Inject a dependency when tests or execution environments need to substitute it. A thin adapter can serve as the injection point. Otherwise, direct imports are fine within the boundaries above.
- Wire injected dependencies at the application or Module entry point. Callers supply the dependencies a Module needs; the Module assembles its own internals.

## Coding

### Implementation and comments

- Avoid storing values that can be derived. Keep hardcoded values to a minimum.
- Do not mix pure calculations and side effects in one function.
- Write code comments in Japanese and keep them consistent with the implementation.

### Types and state

- Define types beforehand and specify function return types.
- Return an object (such as `Result`) when returning state or crossing an I/O boundary.

| the declaration                        | what it holds                                                 |
| -------------------------------------- | ------------------------------------------------------------- |
| a state                                | a discriminated union, never a combination of optionals       |
| a `switch` over a union                | exhaustive: list every case, omit `default`, and rely on lint |
| a field                                | `readonly`                                                    |
| an array                               | `readonly T[]`                                                |
| an argument object                     | not written to                                                |
| a constraint the compiler cannot check | one factory, and the check inside it                          |

- A constraint the compiler cannot check: a brand, a template literal built from a runtime string, or a value that must be validated.
- Assertions are a last resort. Prefer type guards, generics, or overloads first
  1. Allowed only with the **owner's explicit approval**, recorded as an allow entry in
     `scripts/checks/suppression-check/suppression-check.json`, with a suppression comment and `Reason: <日本語>` above it.
     - After runtime validation at boundaries (`JSON.parse`, `fetch`)
     - DOM access with a known element type (handle `null`)
     - Wrong third-party typings
     - Partial mocks for testing
  2. Never
     - `as any`, `as unknown as T`
     - Asserting what may not hold at runtime

### Errors

- Represent failure as a state or throw an error. Never silently report success.
- At a boundary, check that internal and external values match expectations. Throw on a mismatch.
- Catch errors at the outer layer or I/O boundary and convert them into logs or responses according to their kind.

## Test

### Cases and guarantees

Add a test only for an important failure that existing tests do not catch.
Do not mirror the implementation or write tests just to increase coverage or mutation scores.

- Update or remove affected tests in the same change as the implementation.
- Write test descriptions and comments in Japanese and keep them consistent with the tests.
- A case is `(happy|error|empty|boundary) <given> → <result>`.
- `<given>` names a premise that can be built one way.
- `(empty)` is for the empty input or the empty result.
- Choose inputs that would expose a failure in the behavior under test.
- **Improve an existing case before adding a new one.** Revisit its inputs, setup and assertions first.
- Remove or consolidate cases that cover the same risk.
  - Different inputs or case labels alone do not justify separate cases.
  - Preserve existing guarantees when improving or consolidating cases.
- Do not test behavior that is unlikely to occur and whose failure nobody would notice.

### Unit tests

1. Test case
   - **One case tests one risk or one concern.** Split a case that can fail for two independent reasons.
   - Pure logic and values with behavior. Happy and common error paths.
   - Calculation errors, missed conditional branches and flawed exception handling. Especially, values at and immediately around boundaries.
   - For transformations and removals, check what must survive as well as what must change.
   - Be order-independent and safe to run in parallel.
2. Not to test
   - Simple primitive values, booleans, order or presence/absence. Especially, proof of what has been added, changed or removed.
   - Determine the correctness of a state or process—or whether an error has occurred—by inspecting a returned string. Inspecting a string is fundamentally different from checking the actual state.
   - Premises already guaranteed by types, the spec, a schema or a DB constraint.

### Integration tests

- Test only data transfer and sequencing, including I/O. Check types, field names, invocation order and hand-offs between parts.
- When a case spans several states, assert that the data survives each hand-off.
- Test a Module's I/O through its entry point. Test each part's internal logic and branches in its unit tests.

### Test data and doubles

- Create a mock only when the external source defines both input and output types. Never guess a mock's shape.
- Dummy data comes from a factory function, not from a literal written at each test.
- Avoid mutating global/external state (env, `Date`, `fetch`, etc.) directly in tests.
  - If global mocking is unavoidable, use the framework's auto-restoring helpers (e.g. `vi.stubGlobal`) and keep the scope minimal.
- Fixtures include test helpers and representations of things the Module does not own, such as the host, the OS or a format shared by multiple Modules.
- Use fixtures when sharing the same prerequisites.
  - Initial test data, mock objects, fixed states for databases or files, and setup/teardown procedures performed before and after test execution.
- Say how a double or a fixture behaves when it is run outside its test: refuse, do not hang.

## Docs

### Language and coverage

Keep documents consistent with the implementation.
As a general rule, use English for docs intended for agents, and Japanese for docs intended for owner or human users.

- DEFINITION: follow the language and field conventions in [Definition format](definition.format.md).
- ROADMAP: Japanese
- README: must have README and README.ja
- Harness docs (skills, rules, AGENTS): English

### Writing

1. Follow any applicable rules in `rules/`.
2. When editing, preserve the document's structure and formatting unless the change requires otherwise.
   - Keep heading levels, section order, and list style consistent.
3. Use the simplest format that fits the content.
   - Use headings up to level 4 to group related topics.
   - Keep sentences short, with one instruction per item.
   - Nest details and exceptions under the rule they qualify.
   - Use bullets for unordered items and numbered lists for steps or priorities.
   - Use short tables for consistent mappings and fenced code blocks for code.
4. Use bold only for instructions readers must not miss, not for headings or list labels.
