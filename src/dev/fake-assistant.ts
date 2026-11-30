import { inflateSync } from "node:zlib";
import type { FactTopic } from "@/lib/hotel-facts/fact-sheet";
import {
  type Answer,
  type AnswerInput,
  type Assistant,
  AssistantError,
  type Picture,
  type WhichHotel,
  type WhichHotelInput,
} from "@/lib/assistant/assistant";

// A pretend AI for the Instagram assistant, for tests and for trying it on a
// laptop. It finds hotels by their names and towns in the follower's
// message, the post's caption, the creator's nearby posts and the text
// hidden in a pretend picture (the pretend Instagram's stories carry a
// description in the PNG), and answers by copying the facts whose topic the
// question mentions. `down` makes it fail like an AI that can't be reached;
// `answers` overrides the answer for a message, to test what our code does
// with a bad one.
export function fakeAssistant() {
  const state = {
    down: false,
    asked: [] as ({ kind: "whichHotel"; input: WhichHotelInput } | { kind: "answer"; input: AnswerInput })[],
    answers: new Map<string, Answer>(),
  };
  const assistant: Assistant = {
    async whichHotel(input) {
      state.asked.push({ kind: "whichHotel", input });
      if (state.down) throw new AssistantError("The AI answered with error 529.");
      return pretendWhichHotel(input);
    },
    async answer(input) {
      state.asked.push({ kind: "answer", input });
      if (state.down) throw new AssistantError("The AI answered with error 529.");
      return state.answers.get(input.message) ?? pretendAnswer(input);
    },
  };
  return { assistant, state };
}

const plain = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9@]+/g, " ");

// Words that say a message is about a place to stay.
const stayWords =
  /\b(where|hotel|stay|stayed|room|rooms|breakfast|price|prices|cost|book|booking|pool|spa|parking|dog|dogs|pet|pets|kids|check in|check out|view|onde|wo|donde|ou|quarto|fruhstuck|desayuno|pequeno almoco|petit dejeuner)\b/;

export function pretendWhichHotel(input: WhichHotelInput): WhichHotel {
  const message = plain(input.message ?? "");
  const context = plain(
    [input.post?.caption ?? "", input.post?.picture ? pictureText(input.post.picture) : "", ...input.nearbyPosts.map((p) => p.caption)].join(" "),
  );
  const named = (text: string) =>
    input.hotels.filter((hotel) => {
      const name = plain(hotel.name).trim();
      const short = name.replace(/\b(hotel|casa|the|inn)\b/g, "").trim();
      return text.includes(name) || (short.length > 3 && text.includes(short)) || text.includes(`@${name.replace(/ /g, "")}`);
    });
  const inTown = (text: string) =>
    input.hotels.filter((hotel) => hotel.town && new RegExp(`\\b${plain(hotel.town).trim()}\\b`).test(text));

  const language = guessLanguage(input.message ?? "");
  const pick = (hotels: typeof input.hotels, sure: boolean): WhichHotel => ({
    aboutAPlaceToStay: true,
    hotelIds: hotels.map((hotel) => hotel.id),
    sure: sure && hotels.length === 1,
    language,
  });

  for (const text of [message, context]) {
    const byName = named(text);
    if (byName.length > 0) return pick(byName, true);
    const byTown = inTown(text);
    if (byTown.length > 0) return pick(byTown, true);
  }
  if (input.earlierHotelId && input.hotels.some((hotel) => hotel.id === input.earlierHotelId)) {
    return pick(input.hotels.filter((hotel) => hotel.id === input.earlierHotelId), true);
  }
  if (input.message && !stayWords.test(message)) return { aboutAPlaceToStay: false, hotelIds: [], sure: false, language };
  return pick(input.hotels, false);
}

const topicWords: [FactTopic, RegExp][] = [
  ["breakfast", /\b(breakfast|fruhstuck|desayuno|pequeno almoco|petit dejeuner)\b/],
  ["pets", /\b(dog|dogs|pet|pets|cat|hund|cao|perro)\b/],
  ["location", /\b(where|location|area|beach|onde|wo|donde|ou)\b/],
  ["prices", /\b(price|prices|cost|how much|expensive|preco|preis|precio)\b/],
  ["pool_spa", /\b(pool|spa|sauna)\b/],
  ["parking", /\b(parking|park|car)\b/],
  ["kids", /\b(kids|children|baby|family)\b/],
  ["check_in_out", /\b(check in|check out|checkin|checkout|arrive)\b/],
  ["rooms", /\b(room|rooms|view|suite|bed)\b/],
  ["getting_there", /\b(airport|train|bus|taxi|get there)\b/],
];

export function pretendAnswer(input: AnswerInput): Answer {
  const message = plain(input.message);
  const topics = topicWords.filter(([, words]) => words.test(message)).map(([topic]) => topic);
  if (topics.length === 0) return { answer: null, sure: false, why: "It doesn't ask anything the facts cover." };
  const { hotel } = input;
  const facts = topics.flatMap((topic) => hotel.facts.filter((fact) => fact.topic === topic).map((fact) => fact.text));
  const tips = topics.includes("rooms") && hotel.tips ? [`${input.creatorName}'s tip: ${hotel.tips}`] : [];
  if (facts.length === 0 && tips.length === 0) {
    return { answer: null, sure: false, why: `The facts don't say anything about ${topics.join(" or ").replace("_", " ")}.` };
  }
  const place = hotel.town ? `${hotel.name} in ${hotel.town}` : hotel.name;
  const code = hotel.code
    ? `With ${input.creatorName}'s code ${hotel.code} you get ${hotel.discountPercent}% off${hotel.perk ? ` and ${hotel.perk.toLowerCase()}` : ""}.`
    : "";
  const language = guessLanguage(input.message);
  const answer = [`That's ${place}.`, ...facts, ...tips, code, "Check your dates with the link below."]
    .filter(Boolean)
    .join(" ");
  return { answer: language === "en" ? answer : `[${language}] ${answer}`, sure: true, why: null };
}

function guessLanguage(text: string): string {
  const words = plain(text);
  if (/\b(onde|pequeno|quarto|obrigad[oa]|tem)\b/.test(words)) return "pt";
  if (/\b(wo|ist|das|fruhstuck|hund)\b/.test(words)) return "de";
  if (/\b(donde|desayuno|perro|esta)\b/.test(words)) return "es";
  if (/\b(ou|petit|dejeuner|est ce)\b/.test(words)) return "fr";
  return "en";
}

// The pretend Instagram's pictures are PNGs with a description in a text
// chunk, which a real picture wouldn't need. Anything else has no text.
export function pictureText(picture: Picture): string {
  if (picture.mediaType !== "image/png") return "";
  const data = Buffer.from(picture.base64, "base64");
  const texts: string[] = [];
  for (let at = 8; at + 8 <= data.length; ) {
    const length = data.readUInt32BE(at);
    const type = data.toString("latin1", at + 4, at + 8);
    const body = data.subarray(at + 8, at + 8 + length);
    if (type === "tEXt") texts.push(body.toString("latin1").split("\0")[1] ?? "");
    if (type === "zTXt") texts.push(inflateSync(body.subarray(body.indexOf(0) + 2)).toString("latin1"));
    at += 12 + length;
  }
  return texts.join(" ");
}

// The pretend AI behind a pretend Claude Messages API, so a laptop can try
// the assistant without an Anthropic key: the pretend Instagram serves it
// at /pretend-claude (see README). It reads the <input> our Claude
// assistant sends and answers in the shape its output format asks for.
export async function pretendClaudeApi(request: Request): Promise<Response> {
  const body = (await request.json().catch(() => null)) as {
    model?: string;
    messages?: { content: { type: string; text?: string; source?: { media_type: string; data: string } }[] }[];
    output_config?: { format?: { schema?: { properties?: Record<string, unknown> } } };
  } | null;
  const content = body?.messages?.[0]?.content ?? [];
  const text = content.find((block) => block.type === "text")?.text ?? "";
  const image = content.find((block) => block.type === "image")?.source;
  const json = /<input>\n([\s\S]*)\n<\/input>/.exec(text)?.[1];
  const properties = body?.output_config?.format?.schema?.properties ?? {};
  if (!json || !("hotelIds" in properties || "answer" in properties)) {
    return Response.json({ type: "error", error: { type: "invalid_request_error", message: "The pretend AI only plays the Instagram assistant." } }, { status: 400 });
  }
  const input = JSON.parse(json);
  const answer =
    "hotelIds" in properties
      ? pretendWhichHotel({
          ...input,
          post: input.post && {
            caption: input.post.caption,
            picture: image ? { mediaType: image.media_type as Picture["mediaType"], base64: image.data } : null,
          },
        })
      : pretendAnswer(input);
  return Response.json({
    id: `msg_pretend_${Date.now()}`,
    type: "message",
    role: "assistant",
    model: body?.model ?? "pretend",
    content: [{ type: "text", text: JSON.stringify(answer) }],
    stop_reason: "end_turn",
    stop_sequence: null,
    usage: { input_tokens: 0, output_tokens: 0 },
  });
}
