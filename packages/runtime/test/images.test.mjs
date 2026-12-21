import assert from "node:assert/strict";
import { test } from "node:test";

import { createImages, scopeImages } from "../src/images.ts";
import { createSourceUrl } from "../src/source.ts";

function setup() {
  const created = [];
  const document = {
    createElement() {
      const image = {
        decode: () =>
          new Promise((resolve, reject) => {
            image.ready = resolve;
            image.fail = () => reject(new Error("broken"));
          }),
      };
      created.push(image);
      return image;
    },
  };
  const controller = new AbortController();
  return {
    controller,
    created,
    images: createImages(
      controller.signal,
      createSourceUrl((path) => new URL(path, "http://host/app/resources/").href),
      () => document,
    ),
  };
}

async function isPending(promise) {
  const pending = {};
  const next = new Promise((resolve) => setTimeout(resolve, 5, pending));
  return (await Promise.race([promise, next])) === pending;
}

test("preload waits for every image and loads each one once", async () => {
  const { created, images } = setup();
  const loading = images.preload(["a.png", "http://host/app/src/b.png"]);
  const again = images.preload("a.png");
  assert.deepEqual(
    created.map(({ src }) => src),
    ["http://host/app/resources/a.png", "http://host/app/src/b.png"],
  );
  created[0].ready();
  await again;
  assert.equal(await isPending(loading), true);
  created[1].ready();
  await loading;
  await images.preload(["/app/resources/a.png", "/app/src/b.png"]);
  assert.equal(created.length, 2);
});

test("a broken image rejects and can be loaded again", async () => {
  const { created, images } = setup();
  const loading = images.preload("a.png");
  created[0].fail();
  await assert.rejects(loading, /Could not load image: http:\/\/host\/app\/resources\/a\.png/);
  const retry = images.preload("a.png");
  created[1].ready();
  await retry;
});

test("unload releases the given images or all of them", async () => {
  const { created, images } = setup();
  const load = async (...urls) => {
    const before = created.length;
    const loading = images.preload(urls);
    created.slice(before).forEach((image) => image.ready());
    await loading;
    return created.length - before;
  };
  assert.equal(await load("a.png", "b.png"), 2);
  images.unload("a.png");
  assert.equal(await load("a.png", "b.png"), 1);
  images.unload();
  assert.equal(await load("a.png", "b.png"), 2);
});

test("an ended scope stops its own flow but keeps the images", async () => {
  const { created, images } = setup();
  const scope = new AbortController();
  const scoped = scopeImages(scope.signal, images);
  const loading = scoped.preload("a.png");
  scope.abort();
  created[0].ready();
  await assert.rejects(loading, { name: "AbortError" });
  scoped.unload();
  await images.preload("a.png");
  assert.equal(created.length, 1);
});

test("a stopped project does not leave unhandled errors", async () => {
  const { controller, created, images } = setup();
  const unhandled = [];
  const onUnhandled = (error) => unhandled.push(error);
  process.on("unhandledRejection", onUnhandled);
  void images.preload("a.png");
  controller.abort();
  created[0].fail();
  await new Promise((resolve) => setTimeout(resolve, 10));
  process.off("unhandledRejection", onUnhandled);
  assert.deepEqual(unhandled, []);
});
