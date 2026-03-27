import { defineConfig } from "tsup";

const shared = {
  clean: true,
  target: "node16",
  external: ["serialport", "node-pdu", "node-pdu/PDU/Helper.js"]
} as const;

export default defineConfig([
  {
    ...shared,
    entry: [
      "src/index.ts",
      "src/functions/modem.ts",
      "src/functions/pdu.ts",
      "src/functions/ussd.ts"
    ],
    format: ["cjs"],
    bundle: false,
    dts: {
      compilerOptions: {
        module: "CommonJS"
      }
    },
    outDir: "dist",
    outExtension() {
      return { js: ".js" };
    }
  },
  {
    ...shared,
    entry: ["src/index.ts"],
    format: ["esm"],
    bundle: true,
    dts: false,
    outDir: "dist",
    outExtension() {
      return { js: ".mjs" };
    }
  }
]);
