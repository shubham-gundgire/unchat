// The robot tester's view of the library: the same components and functions the
// browser draws with, plus OpenUI's framework-free runtime, bundled for the server.
export { formaFullLibrary as library } from "../src/lib/openui-library.tsx";
export { createRendererRuntime } from "@openuidev/lang-core/runtime";
