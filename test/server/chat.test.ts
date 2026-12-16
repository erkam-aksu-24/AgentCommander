import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { addMessage, APP_DIR, chatContext, chatFile, hasMessages, inboxFor, LEGACY_DIR, memoryKey, messagesFor, projectFile, projectForSender, readChatLines, restoreProjectChat, setChatFrom, unreadFor, visibleTo } from "../../src/chat.js";
import type { Backend, Store } from "../../src/db/api.js";
import { openSql } from "../../src/db/sql/store.js";
import type { Project, Task } from "../../src/store.js";

const tmp = () => mkdtempSync(path.join(os.tmpdir(), "ac-chat-"));
const open = (): Backend => openSql(tmp());
const w = <T>(b: Backend, fn: (st: Store) => T) => b.write("t", "human", fn);
const proj = (name: string, dir = tmp(), extra: Partial<Project> = {}): Project => ({ name, path: dir, git: false, ...extra });
const task = (extra: Partial<Task>): Omit<Task, "id"> => ({ title: "t", description: "", status: "todo", assignee: null, createdBy: "x", createdAt: "", updatedAt: "", log: [], ...extra });

describe("pure helpers", () => {
  it("memoryKey sanitises project names", () => {
    expect(memoryKey(null)).toBe("manager/hafiza");
    expect(memoryKey("My Proj/x")).toBe("manager/hafiza/My_Proj_x");
  });
  it("visibleTo: unscoped on either side sees everything", () => {
    expect(visibleTo(undefined, { project: "a" })).toBe(true);
    expect(visibleTo("a", {})).toBe(true);
    expect(visibleTo("a", { project: "a" })).toBe(true);
    expect(visibleTo("a", { project: "b" })).toBe(false);
  });
  it("chatFile lives under .agentcommander", () => {
    expect(chatFile("/p")).toBe(path.join("/p", APP_DIR, "chat.jsonl"));
  });
});

describe("projectFile", () => {
  it("prefers the new folder, falls back to the legacy one, else the new path", async () => {
    const dir = tmp();
    expect(await projectFile(dir, "ROADMAP.md")).toBe(path.join(dir, APP_DIR, "ROADMAP.md"));
    mkdirSync(path.join(dir, LEGACY_DIR));
    writeFileSync(path.join(dir, LEGACY_DIR, "ROADMAP.md"), "old");
    expect(await projectFile(dir, "ROADMAP.md")).toBe(path.join(dir, LEGACY_DIR, "ROADMAP.md"));
    mkdirSync(path.join(dir, APP_DIR));
    writeFileSync(path.join(dir, APP_DIR, "ROADMAP.md"), "new");
    expect(await projectFile(dir, "ROADMAP.md")).toBe(path.join(dir, APP_DIR, "ROADMAP.md"));
  });
});

describe("messages in the store", () => {
  it("scopes messages to projects and falls back to general chat for unknown ones", async () => {
    const b = open();
    await w(b, st => {
      st.projects.put("A", proj("A"));
      addMessage(st, { from: "user", to: "all", text: "general" });
      addMessage(st, { from: "user", to: "all", text: "in A", project: "A" });
      addMessage(st, { from: "user", to: "all", text: "ghost", project: "Nope" });
    });
    await b.read(st => {
      expect(messagesFor(st, null).map(m => m.text)).toEqual(["general", "ghost"]);
      expect(messagesFor(st, "A").map(m => m.text)).toEqual(["in A"]);
      expect(hasMessages(st, "A")).toBe(true);
      expect(hasMessages(st, "B")).toBe(false);
    });
  });

  it("unread / inbox respect sender, recipients and project scope", async () => {
    const b = open();
    await w(b, st => {
      st.projects.put("A", proj("A"));
      st.projects.put("B", proj("B"));
      addMessage(st, { from: "m", to: "all", text: "bcast" });
      addMessage(st, { from: "m", to: "w1", text: "direct" });
      addMessage(st, { from: "m", to: "w2", text: "other" });
      addMessage(st, { from: "w1", to: "all", text: "mine" });
      addMessage(st, { from: "m", to: "all", text: "pa", project: "A" });
      addMessage(st, { from: "m", to: "all", text: "pb", project: "B" });
    });
    await b.read(st => {
      expect(unreadFor(st, "w1", 0).map(m => m.text)).toEqual(["bcast", "direct", "pa", "pb"]);
      expect(unreadFor(st, "w1", 2).map(m => m.text)).toEqual(["pa", "pb"]);
      expect(unreadFor(st, "w1", 0, "A").map(m => m.text)).toEqual(["bcast", "direct", "pa"]);
      expect(inboxFor(st, "w1").map(m => m.text)).toEqual(["bcast", "direct", "mine", "pa", "pb"]);
      expect(inboxFor(st, "w1", "B").map(m => m.text)).toEqual(["bcast", "direct", "mine", "pb"]);
    });
  });

  it("projectForSender: valid env project, else the sender's active task project, else general", async () => {
    const b = open();
    await w(b, st => {
      st.projects.put("A", proj("A"));
      st.projects.put("B", proj("B"));
      st.tasks.insert(task({ assignee: "w1", status: "in_progress", project: "B" }));
      st.tasks.insert(task({ assignee: "w2", status: "in_progress", project: "Gone" }));
    });
    await b.read(st => {
      expect(projectForSender(st, "w1", " A ")).toBe("A");
      expect(projectForSender(st, "w1", "bogus")).toBe("B");
      expect(projectForSender(st, "w1")).toBe("B");
      expect(projectForSender(st, "w2")).toBeUndefined();
      expect(projectForSender(st, "nobody")).toBeUndefined();
    });
  });

  it("chat context boundary: setChatFrom moves it for projects and for general chat", async () => {
    const b = open();
    await w(b, st => {
      st.projects.put("A", proj("A"));
      for (let i = 0; i < 4; i++) { addMessage(st, { from: "u", to: "all", text: "g" + i }); addMessage(st, { from: "u", to: "all", text: "a" + i, project: "A" }); }
    });
    await w(b, st => {
      const idsA = messagesFor(st, "A").map(m => m.id);
      setChatFrom(st, "A", idsA[2]!);
      const idsG = messagesFor(st, null).map(m => m.id);
      setChatFrom(st, null, idsG[3]!);
      setChatFrom(st, "Missing", 5); // no such project: ignored
    });
    await b.read(st => {
      const a = chatContext(st, "A");
      expect(a.messages.map(m => m.text)).toEqual(["a2", "a3"]);
      expect(a.from).toBe(a.messages[0]!.id);
      expect(chatContext(st, null).messages.map(m => m.text)).toEqual(["g3"]);
    });
  });

  it("project messages are archived to chat.jsonl after commit and can be restored", async () => {
    const dir = tmp();
    const b = open();
    await w(b, st => {
      st.projects.put("A", proj("A", dir));
      addMessage(st, { from: "u", to: "all", text: "héllo ✓", project: "A", kind: "chat" });
    });
    // the append is flushed asynchronously after the commit
    let lines: string[] = [];
    for (let i = 0; i < 50 && !lines.length; i++) { lines = await readChatLines(dir); if (!lines.length) await new Promise(r => setTimeout(r, 20)); }
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0]!)).toMatchObject({ from: "u", text: "héllo ✓", kind: "chat" });

    const b2 = open();
    const restored = await w(b2, st => {
      const p = proj("A", dir);
      st.projects.put("A", p);
      return restoreProjectChat(st, p, lines);
    });
    expect(restored).toBe(1);
    await b2.read(st => expect(messagesFor(st, "A")[0]).toMatchObject({ text: "héllo ✓", kind: "chat", project: "A" }));
  });
});

describe("readChatLines", () => {
  it("strips the BOM, skips blank lines, falls back to .collab, and returns [] if missing", async () => {
    const dir = tmp();
    expect(await readChatLines(dir)).toEqual([]);
    mkdirSync(path.join(dir, LEGACY_DIR));
    writeFileSync(path.join(dir, LEGACY_DIR, "chat.jsonl"), "﻿{\"a\":1}\r\n\r\n  \n{\"b\":2}\n");
    expect(await readChatLines(dir)).toEqual(['{"a":1}', '{"b":2}']);
  });
});

describe("restoreProjectChat", () => {
  const line = (o: object) => JSON.stringify({ from: "u", to: "all", at: "2026-01-01T00:00:00Z", text: "x", ...o });

  it("skips malformed lines and invalid cards, keeps valid cards", async () => {
    const b = open();
    const n = await w(b, st => {
      const p = proj("A");
      st.projects.put("A", p);
      const card = { type: "questions", questions: [] };
      return restoreProjectChat(st, p, ["not json", "[1]", "null", line({ text: 5 }), line({ text: "ok", card: { type: "bogus" } }), line({ text: "carded", card }), ""]);
    });
    expect(n).toBe(2);
    await b.read(st => {
      const msgs = messagesFor(st, "A");
      expect(msgs.map(m => m.text)).toEqual(["ok", "carded"]);
      expect(msgs[0]!.card).toBeUndefined();
      expect(msgs[1]!.card).toMatchObject({ type: "questions" });
    });
  });

  it("restores only the newest 200 and does nothing when the project already has messages", async () => {
    const b = open();
    const lines = Array.from({ length: 250 }, (_, i) => line({ id: i + 1, text: "m" + i }));
    const n = await w(b, st => {
      const p = proj("A");
      st.projects.put("A", p);
      return restoreProjectChat(st, p, lines);
    });
    expect(n).toBe(200);
    await b.read(st => {
      const m = messagesFor(st, "A");
      expect(m[0]!.text).toBe("m50");
      expect(m.at(-1)!.text).toBe("m249");
    });
    expect(await w(b, st => restoreProjectChat(st, proj("A"), lines))).toBe(0);
  });

  it("remaps chatFrom to the restored message id", async () => {
    const b = open();
    const lines = [1, 2, 3, 4].map(i => line({ id: i * 10, text: "m" + i }));
    await w(b, st => {
      const p = proj("A", tmp(), { chatFrom: 25 }); // original id 30 is the first one at or after the boundary
      st.projects.put("A", p);
      restoreProjectChat(st, p, lines);
    });
    await b.read(st => {
      const from = st.projects.get("A")!.chatFrom!;
      expect(chatContext(st, "A").messages.map(m => m.text)).toEqual(["m3", "m4"]);
      expect(from).toBe(messagesFor(st, "A")[2]!.id);
    });
  });
});
