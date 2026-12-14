import assert from "node:assert/strict";
import test from "node:test";
import mongoose from "mongoose";
import { connectDB } from "../src/config/db.js";

const withMongoUri = (t, uri) => {
  const previous = process.env.MONGO_URI;
  process.env.MONGO_URI = uri;
  t.after(() => {
    if (previous === undefined) delete process.env.MONGO_URI;
    else process.env.MONGO_URI = previous;
  });
};

test("Atlas seed-list MongoDB URIs explicitly enable verified TLS", async (t) => {
  withMongoUri(t, "mongodb://user:password@node-a.example.mongodb.net:27017,node-b.example.mongodb.net:27017/app");
  let args;
  t.mock.method(mongoose, "connect", async (...received) => { args = received; });

  await connectDB();

  assert.equal(args[1].tls, true);
  assert.equal(args[0], process.env.MONGO_URI);
});

test("non-Atlas MongoDB URIs keep the existing default connection options", async (t) => {
  withMongoUri(t, "mongodb://localhost:27017/app");
  let args;
  t.mock.method(mongoose, "connect", async (...received) => { args = received; });

  await connectDB();

  assert.equal(args.length, 1);
  assert.equal(args[0], process.env.MONGO_URI);
});
