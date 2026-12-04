"use client";

import { useState } from "react";
import { apiFetch } from "../lib/api";
import { useLangue } from "../lib/langue";

/**
 * Fenêtre « Annuler la facture » (administrateur seulement).
 * La raison est obligatoire. La facture n'est pas effacée : elle passe en
 * « Annulée », ne compte plus dans les totaux, et l'argent sort de la caisse.
 */
export default function DialogueAnnulation({
  factureId,
  numeroRecu,
  onFermer,
  onAnnulee,
}: {
  factureId: string;
  numeroRecu: string;
  onFermer: () => void;
  onAnnulee: () => void;
}) {
  const { t } = useLangue();
  const [raison, setRaison] = useState("");
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState("");

  async function confirmer() {
    if (!raison.trim()) {
      setErreur(t("annulation.erreurRaison"));
      return;
    }
    setEnCours(true);
    setErreur("");
    try {
      const res = await apiFetch(`/registrations/${factureId}/cancel`, {
        method: "PATCH",
        body: JSON.stringify({ raison: raison.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErreur(Array.isArray(data.message) ? data.message.join(", ") : data.message ?? t("annulation.erreur"));
        return;
      }
      onAnnulee();
    } catch {
      setErreur(t("annulation.erreur"));
    } finally {
      setEnCours(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 text-left shadow-xl">
        <h2 className="text-lg font-semibold text-ink">{t("annulation.titre", { numero: numeroRecu })}</h2>
        <p className="mt-2 text-sm text-ink-soft">{t("annulation.explication")}</p>
        <label className="mt-4 flex flex-col gap-1.5 text-sm font-medium text-ink">
          {t("annulation.raison")}
          <textarea
            value={raison}
            onChange={(e) => setRaison(e.target.value)}
            rows={3}
            maxLength={300}
            autoFocus
            placeholder={t("annulation.placeholder")}
            className="rounded-lg border border-ink/15 px-3 py-2 text-base text-ink outline-none focus:border-accent focus:ring-2 focus:ring-accent/20"
          />
        </label>
        {erreur && <p className="mt-3 rounded-lg bg-error/10 px-3 py-2 text-sm text-error">{erreur}</p>}
        <div className="mt-5 flex gap-3">
          <button
            type="button"
            onClick={onFermer}
            disabled={enCours}
            className="h-11 flex-1 rounded-xl border border-ink/15 text-sm font-semibold text-ink hover:bg-paper"
          >
            {t("annulation.retour")}
          </button>
          <button
            type="button"
            onClick={confirmer}
            disabled={enCours || !raison.trim()}
            className="h-11 flex-1 rounded-xl bg-error text-sm font-semibold text-white hover:opacity-90 disabled:opacity-60"
          >
            {enCours ? t("annulation.enCours") : t("annulation.confirmer")}
          </button>
        </div>
      </div>
    </div>
  );
}