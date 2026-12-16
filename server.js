// Compatibility entrypoint shim for Cloud Run revisions or Node runtimes invoking `node server.js`
await import("./server.ts");
