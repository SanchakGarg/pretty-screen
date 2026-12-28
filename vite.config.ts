import preact from "@preact/preset-vite";
import { defineConfig } from "vite";

// base "./" so the built page also opens from a plain folder on the printer.
export default defineConfig({ base: "./", plugins: [preact()], build: { target: "safari16" } });
