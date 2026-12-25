import assert from "node:assert/strict";
import test from "node:test";
import { phraseSettings, resolveBbText } from "../plugin/shared/phrases.ts";

const phrases = [{ key: "bq", text: "仔细 review 代码" }, { key: "发版", text: "发到预览" }];

test("phrases: whole word at the start, case-insensitive, extra text goes after", () => {
  assert.equal(resolveBbText("bq", phrases), "仔细 review 代码");
  assert.equal(resolveBbText(" Bq\n", phrases), "仔细 review 代码");
  assert.equal(resolveBbText("bq　重点看登录", phrases), "仔细 review 代码\n重点看登录");
  assert.equal(resolveBbText("bb bq", phrases), "仔细 review 代码");
  assert.equal(resolveBbText("发版", phrases), "发到预览");
});

test("phrases: bb keeps working and other messages are left alone", () => {
  assert.equal(resolveBbText("bb 跑测试", phrases), "跑测试");
  for (const text of ["bqueue", "看下 bq", "bb", "cc bq", "", "发版吧"]) {
    assert.equal(resolveBbText(text, phrases), null, text);
  }
});

test("phrases: settings default to bq and refuse unusable phrases", () => {
  const parse = (list) => phraseSettings.schema.safeParse({ phrases: list }).success;
  assert.equal(phraseSettings.schema.parse({}).phrases[0].key, "bq");
  assert.equal(parse([{ key: "bw", text: "x" }]), true);
  assert.equal(parse([]), true);
  for (const key of ["", "b w", "BB", "cc", "/bw"]) assert.equal(parse([{ key, text: "x" }]), false, key);
  assert.equal(parse([{ key: "bw", text: " " }]), false);
  assert.equal(parse([{ key: "bw", text: "x" }, { key: "BW", text: "y" }]), false);
});
