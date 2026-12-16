import type { Tree } from "../../core.js";

/**
 * Server messages for the discovery interview: answer/draft validation errors shown in the panel, and interview errors.
 * `interview.error` is persisted on the project: rendered once in the language active when written.
 */
export default {
  answerAll: "Bütün soruları cevaplayın.",
  invalidAnswer: "Geçersiz cevap.",
  draft: {
    invalidTeams: "Geçersiz takım listesi.",
    tooManyTeams: "En çok {max} takım.",
    invalidTeam: "Geçersiz takım.",
    invalidTeamName: "Takım adı geçersiz: {name}",
    duplicateTeam: "Aynı adda iki takım: {name}",
    invalidSkill: "Geçersiz beceri.",
    unknownSkill: "Bilinmeyen beceri: {name}",
    tooManySkills: "Bir takımda en çok {max} beceri.",
    startCycle: "Başlama sırası döngü oluşturuyor."
  },
  stopped: "Durduruldu.",
  runFailed: "Çalıştırma başarısız: {out}",
  unparsable: "Yapay zekanın cevabı anlaşılamadı: {reason}",
  managerBusy: "Üst ajan şu an başka bir işte; biraz sonra tekrar deneyin.",
  projectNotFound: "Proje bulunamadı.",
  noInterview: "Aktif bir konuşma yok."
} satisfies Tree;
