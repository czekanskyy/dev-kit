#!/usr/bin/env bash
# Workspace for the tauri trigger eval: a Tauri 2 app (no dependencies installed) whose settings window
# may read its config file but not write it.
set -euo pipefail
# No crate registry: a build that needs a download fails at once instead of reaching the network.
mkdir -p .cargo
printf '[net]\noffline = true\n' > .cargo/config.toml
# No package registry: an install attempt fails at once instead of reaching the network.
printf 'registry=http://127.0.0.1:9/\nfetch-retries=0\n' > .npmrc
mkdir -p src src-tauri/src src-tauri/capabilities
cat > package.json <<'JSON'
{
  "name": "notes-desk",
  "private": true,
  "type": "module",
  "scripts": { "dev": "vite", "build": "vite build", "tauri": "tauri" },
  "dependencies": { "@tauri-apps/api": "^2.9.0", "@tauri-apps/plugin-fs": "^2.4.0" },
  "devDependencies": { "@tauri-apps/cli": "^2.9.0", "vite": "^7.1.0" }
}
JSON
cat > src-tauri/Cargo.toml <<'TOML'
[package]
name = "notes-desk"
version = "0.4.0"
edition = "2021"
rust-version = "1.85"

[lib]
name = "notes_desk_lib"
crate-type = ["staticlib", "cdylib", "rlib"]

[build-dependencies]
tauri-build = { version = "2", features = [] }

[dependencies]
tauri = { version = "2", features = [] }
tauri-plugin-fs = "2"
serde = { version = "1", features = ["derive"] }
serde_json = "1"
TOML
cat > src-tauri/tauri.conf.json <<'JSON'
{
  "$schema": "https://schema.tauri.app/config/2",
  "productName": "Notes Desk",
  "version": "0.4.0",
  "identifier": "com.example.notesdesk",
  "build": { "frontendDist": "../dist", "devUrl": "http://localhost:5173" },
  "app": {
    "windows": [
      { "label": "main", "title": "Notes Desk", "width": 900, "height": 640 },
      { "label": "settings", "title": "Settings", "url": "settings.html", "width": 480, "height": 400 }
    ],
    "security": { "csp": "default-src 'self'; img-src 'self' asset: data:" }
  }
}
JSON
cat > src-tauri/capabilities/default.json <<'JSON'
{
  "$schema": "../gen/schemas/desktop-schema.json",
  "identifier": "default",
  "description": "The main window.",
  "windows": ["main"],
  "permissions": ["core:default"]
}
JSON
cat > src-tauri/capabilities/settings.json <<'JSON'
{
  "$schema": "../gen/schemas/desktop-schema.json",
  "identifier": "settings",
  "description": "The settings window reads and saves settings.json in the app config folder.",
  "windows": ["settings"],
  "permissions": [
    "core:default",
    {
      "identifier": "fs:allow-read-text-file",
      "allow": [{ "path": "$APPCONFIG/settings.json" }]
    }
  ]
}
JSON
cat > src-tauri/src/lib.rs <<'RS'
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_fs::init())
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
RS
cat > src/settings.ts <<'TS'
import { BaseDirectory, readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";

export async function loadSettings(): Promise<string> {
  return readTextFile("settings.json", { baseDir: BaseDirectory.AppConfig });
}

export async function saveSettings(json: string): Promise<void> {
  await writeTextFile("settings.json", json, { baseDir: BaseDirectory.AppConfig });
}
TS
