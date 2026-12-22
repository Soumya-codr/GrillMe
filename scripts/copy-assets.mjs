// Copies browser-side model/runtime files into /public (run automatically after npm install).
import fs from "node:fs";
const copy = (from, to) => { fs.mkdirSync(to.split("/").slice(0, -1).join("/"), { recursive: true }); fs.copyFileSync(from, to); };
copy("node_modules/pdfjs-dist/build/pdf.worker.min.mjs", "public/pdf.worker.min.mjs");
const vad = "node_modules/@ricky0123/vad-web/dist/", ort = "node_modules/onnxruntime-web/dist/";
for (const f of ["vad.worklet.bundle.min.js", "silero_vad_v5.onnx", "silero_vad_legacy.onnx"]) copy(vad + f, "public/vad/" + f);
for (const f of ["ort-wasm-simd-threaded.mjs", "ort-wasm-simd-threaded.wasm", "ort-wasm-simd-threaded.jsep.mjs", "ort-wasm-simd-threaded.jsep.wasm"]) copy(ort + f, "public/vad/" + f);
