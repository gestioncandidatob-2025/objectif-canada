"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "../lib/api";
import { useLangue } from "../lib/langue";
import { CentreAccessible, enregistrerSession, lireCentresAccessibles } from "../lib/session";

/**
 * Bouton « Changer de centre », pour une personne qui a un compte dans
 * plusieurs centres avec le même email (ex : un directeur à Yaoundé et à
 * Douala). Elle passe d'un centre à l'autre sans retaper son mot de passe.
 * Rien ne s'affiche pour une personne qui n'a qu'un centre.
 *
 * `sombre` : couleurs pour le menu foncé de l'espace super admin.
 * `className` : marge autour du bouton (seulement quand il s'affiche).
 */
export default function ChangerDeCentre({
  centreActuel,
  sombre = false,
  className = "",
}: {
  centreActuel: string;
  sombre?: boolean;
  className?: string;
}) {
  const { t } = useLangue();
  const [centres, setCentres] = useState<CentreAccessible[]>([]);
  const [ouvert, setOuvert] = useState(false);
  const [enCours, setEnCours] = useState<string | null>(null);
  const [erreur, setErreur] = useState("");

  useEffect(() => {
    setCentres(lireCentresAccessibles());
  }, []);

  if (centres.length < 2) return null;

  async function choisir(centre: CentreAccessible) {
    if (centre.centreId === centreActuel) {
      setOuvert(false);
      return;
    }
    setEnCours(centre.centreId);
    setErreur("");
    try {
      const res = await apiFetch("/auth/switch-center", {
        method: "POST",
        body: JSON.stringify({ centreId: centre.centreId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErreur(Array.isArray(data.message) ? data.message.join(", ") : data.message ?? t("centres.erreur"));
        return;
      }
      enregistrerSession(data);
      // Rechargement complet : toutes les pages repartent avec le nouveau centre
      window.location.href = data.user?.role === "super_admin" ? "/super-admin" : "/bienvenue";
    } catch {
      setErreur(t("centres.erreur"));
    } finally {
      setEnCours(null);
    }
  }

  return (
    <div className={className}>
      <button
        type="button"
        onClick={() => setOuvert(true)}
        className={
          "flex w-full items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition " +
          (sombre
            ? "border border-white/20 text-white/90 hover:bg-white/10"
            : "border border-ink/15 text-ink hover:border-accent hover:text-accent")
        }
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4" aria-hidden="true">
          <path d="M7 7h11l-3-3M17 17H6l3 3" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        {t("centres.changer")}
      </button>

      {ouvert && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4" onClick={() => setOuvert(false)}>
          <div
            className="w-full max-w-sm rounded-2xl bg-white p-5 text-ink shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-lg font-semibold">{t("centres.titre")}</h2>
            <p className="mt-1 text-sm text-ink-soft">{t("centres.texteChanger")}</p>
            {erreur && <p className="mt-3 rounded-lg bg-error/10 px-3 py-2 text-sm text-error">{erreur}</p>}
            <ul className="mt-4 space-y-2">
              {centres.map((c) => {
                const actuel = c.centreId === centreActuel;
                return (
                  <li key={c.centreId}>
                    <button
                      type="button"
                      onClick={() => choisir(c)}
                      disabled={enCours !== null}
                      className={
                        "flex w-full items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left transition disabled:opacity-60 " +
                        (actuel ? "border-accent bg-accent/5" : "border-ink/15 hover:border-accent")
                      }
                    >
                      <span>
                        <span className="block font-semibold">{c.nomCentre}</span>
                        <span className="text-xs text-ink-soft">{roleLisible(c.role, t)}</span>
                      </span>
                      <span className="text-xs font-medium text-accent">
                        {actuel ? t("centres.actuel") : enCours === c.centreId ? t("centres.ouverture") : ""}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            <button
              type="button"
              onClick={() => setOuvert(false)}
              className="mt-4 h-10 w-full rounded-xl border border-ink/15 text-sm font-medium hover:bg-paper"
            >
              {t("centres.fermer")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Rôle affiché sous le nom du centre */
export function roleLisible(role: string, t: (cle: string) => string) {
  if (role === "admin" || role === "secretariat") return t(`roles.${role}`);
  if (role === "super_admin") return t("centres.equipeHreff");
  return role;
}