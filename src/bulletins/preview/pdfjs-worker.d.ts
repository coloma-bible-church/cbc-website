// pdf.js's worker has no types of its own. Imported only to run it on the server's thread
// (./render.ts), which needs nothing from it but WorkerMessageHandler.
declare module 'pdfjs-dist/legacy/build/pdf.worker.mjs' {
  export const WorkerMessageHandler: unknown
}
