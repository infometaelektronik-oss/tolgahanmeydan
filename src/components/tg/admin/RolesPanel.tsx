import { useCallback, useEffect, useState } from "react";
import { ShieldCheck, Users } from "lucide-react";
import { adminJson } from "@/lib/admin-session.client";

type MemberRow = {
  userId: string;
  email: string;
  roles: string[];
  createdAt: string;
};

const ROLES = [
  { id: "admin", label: "Admin", hint: "Tam yetki (sistem)" },
  { id: "super_admin", label: "Süper Admin", hint: "Tüm modüller + rol yönetimi" },
  { id: "content_editor", label: "İçerik Editörü", hint: "Kart/bölüm düzenleme" },
  { id: "tech_operator", label: "Teknik Operatör", hint: "Kazıyıcı, loglar, sistem" },
] as const;

export function RolesPanel() {
  const [members, setMembers] = useState<MemberRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [note, setNote] = useState<string | null>(null);
  const [query, setQuery] = useState("");

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const json = await adminJson("/api/admin/roles");
      setMembers(json.members || []);
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Yüklenemedi");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const toggle = async (userId: string, role: string, grant: boolean) => {
    setNote(null);
    try {
      await adminJson("/api/admin/roles/set", {
        method: "POST",
        body: JSON.stringify({ userId, role, grant }),
      });
      refresh();
    } catch (e) {
      setNote(e instanceof Error ? e.message : "İşlem başarısız");
    }
  };

  const filtered = members.filter((m) => m.email.toLowerCase().includes(query.toLowerCase()));

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-5">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-500/20 text-amber-200">
            <Users className="h-6 w-6" />
          </div>
          <div>
            <h3 className="text-lg font-semibold text-white">Rol Bazlı Yönetim (RBAC)</h3>
            <p className="text-xs text-slate-400">
              Cloud SQL kullanıcı yetkileri: Süper Admin, İçerik Editörü ve Teknik Operatör rolleri.
            </p>
          </div>
        </div>
        <div className="mt-4 grid gap-2 sm:grid-cols-4">
          {ROLES.map((r) => (
            <div key={r.id} className="rounded-xl border border-slate-800 bg-[#0B1120] p-3">
              <div className="text-xs font-semibold text-white">{r.label}</div>
              <div className="text-[11px] text-slate-400">{r.hint}</div>
            </div>
          ))}
        </div>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="E-posta ara…"
          className="mt-4 w-full rounded-lg border border-slate-700 bg-[#0B1120] px-3 py-2 text-xs text-white sm:max-w-xs"
        />
        {note && <div className="mt-3 text-xs text-amber-300">{note}</div>}
      </div>

      <div className="rounded-xl border border-slate-800 bg-[#0F172A]">
        <div className="border-b border-slate-800 px-4 py-3 text-xs font-semibold text-white">
          Kullanıcılar ({filtered.length})
        </div>
        {loading ? (
          <div className="p-6 text-center text-xs text-slate-400">Yükleniyor…</div>
        ) : filtered.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">
            Kayıtlı kullanıcı bulunamadı.
          </div>
        ) : (
          <div className="divide-y divide-slate-800">
            {filtered.map((m) => (
              <div key={m.userId} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs font-semibold text-white">
                    <ShieldCheck className={`h-4 w-4 ${m.roles.length ? "text-emerald-400" : "text-slate-600"}`} />
                    <span className="truncate">{m.email}</span>
                  </div>
                  <div className="mt-1 font-mono text-[10px] text-slate-500">
                    kayıt: {new Date(m.createdAt).toLocaleDateString("tr-TR")}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {ROLES.map((r) => {
                    const has = m.roles.includes(r.id);
                    return (
                      <button
                        key={r.id}
                        onClick={() => toggle(m.userId, r.id, !has)}
                        className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                          has
                            ? "bg-emerald-600 text-white"
                            : "border border-slate-700 bg-[#0B1120] text-slate-400 hover:bg-slate-800"
                        }`}
                      >
                        {r.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
