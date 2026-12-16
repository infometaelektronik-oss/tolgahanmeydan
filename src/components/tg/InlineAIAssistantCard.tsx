import { useRef, useState } from "react";
import { Bot, Loader2, Send, Sparkles, ChevronDown, ChevronUp, Tv2, Film } from "lucide-react";
import ReactMarkdown from "react-markdown";
import {
  customerFetch,
  isCustomerNavAllowed,
  type CustomerEntitlement,
} from "@/lib/customer-session.client";

type Msg = {
  id: string;
  role: "user" | "assistant";
  text: string;
};

type Props = {
  view?: "home" | "live";
  onNavigate?: (navIdx: number) => void;
  customer?: CustomerEntitlement | null;
};

const QUICK_PROMPTS: Record<"home" | "live", string[]> = {
  home: [
    "Bu akşam ne izlesem?",
    "Türk spor kanalları hangileri?",
    "En iyi Türk belgeselleri",
    "TG NexoRA TV yayın akışı",
  ],
  live: [
    "Hangi spor kanalları açık?",
    "EBA TV ve çocuk kanalları",
    "Türk belgesel kanallarını göster",
    "Ulusal canlı TV öner",
  ],
};

function parseChatStreamText(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("0:")) {
    const lines = trimmed.split("\n").filter((l) => l.startsWith("0:"));
    const joined = lines
      .map((l) => {
        try {
          return JSON.parse(l.slice(2));
        } catch {
          return l.slice(2);
        }
      })
      .join("");
    return joined;
  }
  try {
    const parsed = JSON.parse(trimmed);
    if (typeof parsed?.reply === "string") return parsed.reply;
    if (typeof parsed?.text === "string") return parsed.text;
  } catch {
    // raw plain text
  }
  return trimmed;
}

export function InlineAIAssistantCard({ view = "home", onNavigate, customer }: Props) {
  const [expanded, setExpanded] = useState(false);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const sendPrompt = async (promptText: string) => {
    const clean = promptText.trim();
    if (!clean || busy) return;
    setError(null);
    setExpanded(true);
    const userMsg: Msg = { id: `u-${Date.now()}`, role: "user", text: clean };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput("");
    setBusy(true);

    setTimeout(() => {
      scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
    }, 60);

    try {
      const res = await customerFetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contextView: view,
          messages: nextHistory.map((m) => ({
            role: m.role,
            content: m.text,
          })),
        }),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => null);
        throw new Error(
          errBody?.error ||
            (res.status === 429 ? "Çok hızlı istek gönderildi, birkaç saniye bekleyin." : `HTTP ${res.status}`),
        );
      }
      const raw = await res.text();
      const answer = parseChatStreamText(raw) || "Şu an yanıt oluşturulamadı, lütfen tekrar deneyin.";
      setMessages((prev) => [...prev, { id: `a-${Date.now()}`, role: "assistant", text: answer }]);
      setTimeout(() => {
        scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
      }, 60);
    } catch (e: any) {
      setError(e?.message || "Asistana bağlanılamadı.");
    } finally {
      setBusy(false);
    }
  };

  const quickList = QUICK_PROMPTS[view];

  return (
    <section
      aria-label="TG NexoRA TV Yapay Zeka Asistanı"
      className="mx-auto my-6 w-full max-w-4xl rounded-3xl border border-purple-500/35 bg-gradient-to-br from-[#160b2c]/95 via-slate-950/95 to-black/95 p-4 shadow-[0_16px_50px_rgba(124,58,237,0.28)] backdrop-blur-xl sm:p-5"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="relative flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-fuchsia-400/40 bg-black shadow-[0_0_20px_rgba(168,85,247,0.5)]">
            <img
              src="/assets/aistudio/Neon_Krom_TG_NEXORA_Logosu_33dc864a.png"
              alt="TG NexoRA TV AI"
              className="h-full w-full object-cover"
            />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-purple-500/20 px-2.5 py-0.5 text-[10px] font-black uppercase tracking-widest text-purple-200 border border-purple-400/30">
                <Sparkles className="h-3 w-3 text-fuchsia-300" />
                TG NexoRA TV AI
              </span>
              <span className="text-[11px] font-bold text-emerald-300">
                ● Canlı Katalog Bağlı
              </span>
            </div>
            <h2 className="mt-1 text-sm font-black tracking-tight text-white sm:text-base">
              {view === "live"
                ? "Canlı Yayın, Spor, Belgesel & EBA TV Asistanı"
                : "Film, Dizi & Canlı Kanal Yapay Zeka Rehberi"}
            </h2>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {onNavigate && view === "home" && isCustomerNavAllowed(customer, 1) && (
            <button
              type="button"
              onClick={() => onNavigate(1)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-bold text-white/80 hover:bg-white/15"
            >
              <Tv2 className="h-3.5 w-3.5 text-rose-400" />
              Canlı TV
            </button>
          )}
          {onNavigate && view === "live" && isCustomerNavAllowed(customer, 4) && (
            <button
              type="button"
              onClick={() => onNavigate(4)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-bold text-white/80 hover:bg-white/15"
            >
              <Film className="h-3.5 w-3.5 text-purple-400" />
              Dizi & Film
            </button>
          )}
          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="inline-flex items-center gap-1 rounded-xl border border-purple-500/30 bg-purple-500/15 px-3 py-1.5 text-xs font-bold text-purple-200 hover:bg-purple-500/25"
            >
              {expanded ? (
                <>
                  Daralt <ChevronUp className="h-3.5 w-3.5" />
                </>
              ) : (
                <>
                  Sohbeti Aç ({messages.length}) <ChevronDown className="h-3.5 w-3.5" />
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Quick suggestions */}
      <div className="mt-3 flex flex-wrap gap-2">
        {quickList.map((chip) => (
          <button
            key={chip}
            type="button"
            disabled={busy}
            onClick={() => sendPrompt(chip)}
            className="rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-semibold text-white/80 transition hover:border-purple-400/50 hover:bg-purple-500/20 hover:text-white disabled:opacity-50"
          >
            {chip}
          </button>
        ))}
      </div>

      {/* Conversation panel when active */}
      {expanded && (
        <div
          ref={scrollRef}
          className="mt-3 max-h-64 space-y-2.5 overflow-y-auto rounded-2xl border border-white/10 bg-black/50 p-3 scrollbar-hide"
        >
          {messages.length === 0 && (
            <div className="flex items-center gap-2 text-xs text-white/60">
              <Bot className="h-4 w-4 text-purple-300" />
              İstediğiniz kanal, maç, belgesel, film veya diziyi sorun — katalogdan anında önerelim.
            </div>
          )}
          {messages.map((m) => (
            <div key={m.id} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
              <div
                className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs sm:text-sm leading-relaxed ${
                  m.role === "user"
                    ? "bg-purple-600 text-white font-semibold"
                    : "border border-white/10 bg-white/5 text-white/90"
                }`}
              >
                {m.role === "user" ? (
                  m.text
                ) : (
                  <div className="prose prose-sm prose-invert max-w-none prose-p:my-1 prose-ul:my-1 prose-strong:text-purple-200">
                    <ReactMarkdown>{m.text}</ReactMarkdown>
                  </div>
                )}
              </div>
            </div>
          ))}
          {busy && (
            <div className="flex items-center gap-2 text-xs text-purple-200">
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> Yanıt hazırlanıyor…
            </div>
          )}
          {error && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
              {error}
            </div>
          )}
        </div>
      )}

      {/* Centered prompt input */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendPrompt(input);
        }}
        className="mt-3 flex items-center gap-2"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Örn: BeIN Sports / TRT Spor / EBA TV veya yerli film öner…"
          disabled={busy}
          className="flex-1 rounded-2xl border border-white/15 bg-black/60 px-4 py-2.5 text-xs sm:text-sm text-white placeholder:text-white/40 outline-none transition focus:border-fuchsia-400 focus:ring-2 focus:ring-fuchsia-500/30"
        />
        <button
          type="submit"
          disabled={busy || !input.trim()}
          className="inline-flex h-10 items-center justify-center gap-1.5 rounded-2xl bg-gradient-to-r from-purple-600 to-fuchsia-600 px-4 text-xs font-black text-white shadow-[0_0_20px_rgba(168,85,247,0.4)] transition hover:opacity-95 disabled:opacity-40"
        >
          <Send className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Sor</span>
        </button>
      </form>
    </section>
  );
}
