/// <reference types="node" />
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Guards the frontend <-> Rust boundary. Nothing type-checks across it: a field or
// command renamed on one side still passes every other test and only shows up in
// the built app as blank columns or a dead button. These checks read both sides'
// source and fail on any drift.

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const root = (rel: string) => resolve(repo, rel);
const read = (rel: string) => readFileSync(root(rel), "utf8");

const NUMBER_TYPES = new Set(["i64", "u64", "u32", "u8", "f64"]);

function rustToTs(type: string): string {
  const t = type.trim();
  const option = t.match(/^Option<(.+)>$/);
  if (option) return `${rustToTs(option[1])}|null`;
  const vec = t.match(/^Vec<(.+)>$/);
  if (vec) return `${rustToTs(vec[1])}[]`;
  if (t === "String" || t === "&'static str") return "string";
  if (t === "()") return "void";
  if (t === "bool") return "boolean";
  if (NUMBER_TYPES.has(t)) return "number";
  return t;
}

function fields(body: string, pattern: RegExp): Map<string, string> {
  return new Map([...body.matchAll(pattern)].map((m) => [m[1], m[2].replace(/\s+/g, "")]));
}

function rustStructs(): Map<string, Map<string, string>> {
  const src = read("src-tauri/src/models/mod.rs");
  const structs = new Map<string, Map<string, string>>();
  for (const [, name, body] of src.matchAll(/pub struct (\w+) \{([^}]*)\}/g)) {
    const rust = fields(body, /pub (\w+): ([^,]+),/g);
    structs.set(name, new Map([...rust].map(([field, type]) => [field, rustToTs(type)])));
  }
  return structs;
}

function tsInterfaces(): Map<string, Map<string, string>> {
  const src = read("src/lib/types/index.ts");
  const interfaces = new Map<string, Map<string, string>>();
  for (const [, name, body] of src.matchAll(/export interface (\w+) \{([^}]*)\}/g)) {
    interfaces.set(name, fields(body, /(\w+): ([^;]+);/g));
  }
  return interfaces;
}

const camel = (snake: string) => snake.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());

function commandReturn(signature: string): string {
  const result = signature.trim().match(/^Result<(.+),\s*String>$/);
  return rustToTs(result ? result[1] : signature);
}

// Rust command name -> argument names as the frontend must send them (camelCase) and return type.
function rustCommands(): Map<string, { args: string[]; ret: string }> {
  const dir = "src-tauri/src/commands";
  const commands = new Map<string, { args: string[]; ret: string }>();
  for (const file of readdirSync(root(dir)).filter((f) => f.endsWith(".rs"))) {
    const src = read(`${dir}/${file}`);
    for (const [, name, params, ret] of src.matchAll(
      /#\[tauri::command\]\s*pub (?:async )?fn (\w+)\(([^)]*)\)\s*->\s*([^{]+)\{/g
    )) {
      const args = [...params.matchAll(/(\w+)\s*:\s*(State<)?/g)]
        .filter((m) => !m[2])
        .map((m) => camel(m[1]));
      commands.set(name, { args, ret: commandReturn(ret) });
    }
  }
  return commands;
}

function registeredCommands(): string[] {
  const handler = read("src-tauri/src/lib.rs").match(/generate_handler!\[([^\]]*)\]/);
  if (!handler) throw new Error("generate_handler! not found in lib.rs");
  return [...handler[1].matchAll(/commands::(\w+)/g)].map((m) => m[1]);
}

function frontendInvokes(): { name: string; ret: string; args: string[] }[] {
  const src = read("src/lib/services/tauri.ts");
  return [...src.matchAll(/invoke<([^>]*)>\("(\w+)"(?:,\s*\{([^}]*)\})?\)/g)].map((m) => ({
    name: m[2],
    ret: m[1].replace(/\s+/g, ""),
    args: (m[3] ?? "")
      .split(",")
      .map((a) => a.split(":")[0].trim())
      .filter(Boolean),
  }));
}

describe("Rust models and TypeScript types", () => {
  it("serialize field names as-is (no serde renames to account for)", () => {
    expect(read("src-tauri/src/models/mod.rs")).not.toMatch(/serde\(\s*rename/);
  });

  const interfaces = tsInterfaces();
  for (const [name, rust] of rustStructs()) {
    it(`${name} has the same fields and types on both sides`, () => {
      const ts = interfaces.get(name);
      expect(ts, `no TypeScript interface ${name}`).toBeDefined();
      expect(Object.fromEntries(ts!)).toEqual(Object.fromEntries(rust));
    });
  }
});

describe("Tauri commands", () => {
  const commands = rustCommands();
  const registered = registeredCommands();

  it("every registered command exists in the commands module", () => {
    expect(registered.filter((name) => !commands.has(name))).toEqual([]);
  });

  it("every defined command is registered", () => {
    expect([...commands.keys()].filter((name) => !registered.includes(name))).toEqual([]);
  });

  const invokes = frontendInvokes();

  it("the frontend wrapper calls every registered command", () => {
    const called = new Set(invokes.map((i) => i.name));
    expect(registered.filter((name) => !called.has(name))).toEqual([]);
  });

  for (const { name, args, ret } of invokes) {
    it(`${name} is called with the arguments Rust expects`, () => {
      expect(registered, `${name} is not a registered command`).toContain(name);
      expect([...args].sort()).toEqual([...(commands.get(name)?.args ?? [])].sort());
    });

    it(`${name} expects the type Rust returns`, () => {
      expect(ret).toBe(commands.get(name)?.ret);
    });
  }

  it("all invokes go through the wrapper this test reads", () => {
    const offenders = readdirSync(root("src"), { recursive: true })
      .map(String)
      .filter((f) => /\.(ts|svelte)$/.test(f) && !f.endsWith(".test.ts"))
      .filter((f) => f !== "lib/services/tauri.ts")
      .filter((f) => read(`src/${f}`).includes("@tauri-apps/api/core"));
    expect(offenders).toEqual([]);
  });
});
