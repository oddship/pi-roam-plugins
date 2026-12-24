import {
  editor,
  viewer,
  method,
  obj,
  str,
  bool,
} from "@earendil-works/pi-roam/v1";
import { reader } from "./plugin.ts";
export const messages = reader.messages({
  en: {
    title: "Reader",
    read: "Read subscriptions and articles",
    edit: "Manage feeds, configure server polling, and update shared searches and reading status",
  },
});
export const View = reader.view("inbox");
const url = str({ min: 1, max: 2048 });
export const Library = reader.thing("library", {
  version: 2,
  make: { atLeast: editor },
  state: { library: str() },
  methods: {
    background: method(obj({ on: bool() })),
    topic: method(obj({ query: str({ min: 1, max: 100 }), remove: bool() })),
    sync: method(obj({ url, add: bool(), folder: str({ max: 60 }) }), str()),
    manage: method(obj({ url, remove: bool(), folder: str({ max: 60 }) })),
    mark: method(obj({ id: str({ max: 64 }), saved: bool(), on: bool() })),
  },
  ticks: {
    read: {
      atLeast: viewer,
      label: messages.message("read"),
      gives: ["library"],
    },
    edit: {
      atLeast: editor,
      for: "people",
      label: messages.message("edit"),
      gives: ["read", "background", "topic", "sync", "manage", "mark"],
    },
  },
});
