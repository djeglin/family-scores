import { getStore } from "@netlify/blobs";
import type { Context } from "@netlify/functions";

const store = getStore({ name: "scores" });

const defaults = new Map();
defaults.set("dad", "2");
defaults.set("mum", "4");
defaults.set("david", "14");
defaults.set("nic", "13");

export default async (req: Request, context: Context) => {
  const { method, body } = req;

  // CORS preflight
  if (method === "OPTIONS") {
    return {
      statusCode: 204,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
        "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE",
      },
    };
  }

  try {
    let response;

    switch (method) {
      case "GET":
        response = await handleGet();
        break;
      case "DELETE":
        response = await handleDelete();
        break;
      case "POST":
        response = await handlePost(body);
        break;
      default:
        return new Response(JSON.stringify({ error: "Method not allowed" }), { status: 405 });
    }
    return new Response(JSON.stringify(response));
  } catch (error) {
    console.error("Database error:", error);
    return {
      statusCode: 500,
      body: JSON.stringify({ error: "Database error", message: error }),
    };
  }
};

async function handleGet() {
  const storeDad = await store.get("dad");
  const storeMum = await store.get("mum");
  const storeDavid = await store.get("david");
  const storeNic = await store.get("nic");

  const dad = storeDad || "2";
  const mum = storeMum || "4";
  const david = storeDavid || "14";
  const nic = storeNic || "13";

  if (storeDad == null) {
    console.log("Store is empty. Populating blob...");
    store.set("dad", dad);
    store.set("mum", mum);
    store.set("david", david);
    store.set("nic", nic);
  }

  return { dad, mum, david, nic };
}

async function handleDelete() {
  store.set("dad", "0");
  store.set("mum", "0");
  store.set("david", "0");
  store.set("nic", "0");

  return await handleGet();
}

async function handlePost(data) {
  const { name, score } = data;
  store.set(name, String(score));
  return { name, score };
}
