import basicSsl from "@vitejs/plugin-basic-ssl";
import { defineConfig } from "vite";
import fs from "fs";
import path from "path";
import mkcert from "vite-plugin-mkcert";
export default defineConfig({
	server: {
		https: {
			key: fs.readFileSync(path.resolve(__dirname, "./localhost+2-key.pem")), // Adjust filename
			cert: fs.readFileSync(path.resolve(__dirname, "./localhost+2.pem")), // Adjust filename
		},
		host: "0.0.0.0", // To access from mobile over local network
	},
	plugins: [basicSsl()],
	worker: {
		format: "es", // Important for modern worker syntax and WASM imports
	},
	build: {
		target: "esnext", // Ensures top-level await is supported if used
	},
});
