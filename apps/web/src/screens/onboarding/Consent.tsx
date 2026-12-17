import type { ConsentInput, MeDto } from "@form/shared";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, Checkbox, Sheet } from "../../components/ui";
import { api } from "../../lib/api";
import { useSession } from "../../lib/session";
import { LEGAL_DOCS } from "./legal";

export const CONSENT_VERSION = "2026-12";

export function ConsentStep({ onDone }: { onDone: () => void }) {
  const { t, i18n } = useTranslation();
  const { setMe } = useSession();
  const [age, setAge] = useState(false);
  const [terms, setTerms] = useState(false);
  const [privacy, setPrivacy] = useState(false);
  const [health, setHealth] = useState(false);
  const [busy, setBusy] = useState(false);
  const [doc, setDoc] = useState<"terms" | "privacy" | null>(null);
  const lang = i18n.language === "en" ? "en" : "ru";

  const submit = async () => {
    setBusy(true);
    try {
      const consents: ConsentInput[] = [
        { type: "age_confirmation", granted: true, version: CONSENT_VERSION },
        { type: "terms", granted: true, version: CONSENT_VERSION },
        { type: "privacy", granted: true, version: CONSENT_VERSION },
        { type: "health_data", granted: health, version: CONSENT_VERSION },
      ];
      setMe(await api<MeDto>("/consents", { method: "POST", body: { consents } }));
      onDone();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-full flex-col" data-testid="consent-step">
      <h1 className="text-[30px] font-bold leading-tight tracking-tight">{t("consent.title")}</h1>
      <p className="mt-2 text-[15px] text-ink-2">{t("consent.lead")}</p>
      <div className="mt-6 space-y-2.5">
        <Checkbox testId="consent-age" checked={age} onChange={setAge}>
          {t("consent.age")}
        </Checkbox>
        <Checkbox testId="consent-terms" checked={terms} onChange={setTerms}>
          {t("consent.terms")}{" "}
          <span role="link" className="text-accent underline" onClick={(e) => (e.stopPropagation(), setDoc("terms"))}>
            ({t("consent.readTerms")})
          </span>
        </Checkbox>
        <Checkbox testId="consent-privacy" checked={privacy} onChange={setPrivacy}>
          {t("consent.privacy")}{" "}
          <span role="link" className="text-accent underline" onClick={(e) => (e.stopPropagation(), setDoc("privacy"))}>
            ({t("consent.readPrivacy")})
          </span>
        </Checkbox>
        <Checkbox testId="consent-health" checked={health} onChange={setHealth}>
          {t("consent.health")}
          <span className="mt-1 block text-[13px] text-ink-3">{t("consent.healthHint")}</span>
        </Checkbox>
      </div>
      <p className="mt-4 text-[12px] text-ink-3">{t("consent.draftNote")}</p>
      <div className="mt-auto pt-6">
        <Button block data-testid="consent-continue" disabled={!(age && terms && privacy)} loading={busy} onClick={submit}>
          {t("consent.continue")}
        </Button>
      </div>
      <Sheet open={doc !== null} onClose={() => setDoc(null)} title={doc === "terms" ? t("consent.readTerms") : t("consent.readPrivacy")}>
        <div className="whitespace-pre-line text-[14px] leading-relaxed text-ink-2">{doc ? LEGAL_DOCS[lang][doc] : ""}</div>
      </Sheet>
    </div>
  );
}
