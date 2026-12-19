/* Localization table for Kratos / RUNSTR Watch App on SpellboundOS.
 * Covers all 25 SpellboundOS languages:
 * 22 EU languages (all EU official languages except Irish and Maltese),
 * plus Russian (ru), Chinese (zh), and Japanese (ja).
 */
#ifndef KRATOS_I18N_H
#define KRATOS_I18N_H

#include "spellbound.h"

typedef struct {
  i32 code;
  const char *connected;
  const char *start_1;
  const char *start_2;
  const char *disconnected;
  const char *open_1;
  const char *open_2;
  const char *distance;
  const char *paused;
  const char *avg_speed;
  const char *calories;
  const char *tap_controls;
  const char *pace;
  const char *cur_speed;
  const char *cmd_sent;
  const char *lap_marked;
  const char *pause_btn;
  const char *resume_btn;
  const char *lap_btn;
  const char *stop_btn;
  const char *confirm_btn;
  const char *sport_running;
  const char *sport_marathon;
  const char *sport_trail;
  const char *sport_cycling;
  const char *sport_gravel;
  const char *sport_mtb;
  const char *sport_hiking;
  const char *sport_walking;
  const char *sport_nordic;
  const char *sport_skialp;
  const char *sport_workout;
} kratos_strings_t;

static const kratos_strings_t KRATOS_LANGS[] = {
  /* 1. English (en) — default fallback */
  {
    SB_LANG('e', 'n'),
    "Connected", "Start a workout", "in Kratos or RUNSTR",
    "Disconnected", "Open SpellboundFit", "on your phone",
    "DISTANCE", "PAUSED", "AVG SPEED", "CALORIES", "Tap for controls",
    "PACE", "SPEED", "Command sent", "Lap marked",
    "PAUSE", "RESUME", "LAP", "STOP", "CONFIRM?",
    "RUN", "MARATHON", "TRAIL", "CYCLING", "GRAVEL", "MTB",
    "HIKING", "WALK", "NORDIC SKI", "SKIALP", "WORKOUT"
  },
  /* 2. Italiano (it) */
  {
    SB_LANG('i', 't'),
    "Collegato", "Avvia un allenamento", "su Kratos o RUNSTR",
    "Scollegato", "Apri SpellboundFit", "sul telefono",
    "DISTANZA", "PAUSA", "VEL. MEDIA", "CALORIE", "Tocca per controlli",
    "PASSO", "ATTUALE", "Comando inviato", "Giro registrato",
    "PAUSA", "RIPRENDI", "GIRO", "STOP", "SICURO?",
    "CORSA", "FONDO", "TRAIL", "BICI", "GRAVEL", "MTB",
    "TREKKING", "CAMMINO", "SCI FONDO", "SKIALP", "ALLENAMENTO"
  },
  /* 3. Български (bg) */
  {
    SB_LANG('b', 'g'),
    "Свързан", "Започни тренировка", "в Kratos или RUNSTR",
    "Прекъснат", "Отвори SpellboundFit", "на телефона",
    "РАЗСТОЯНИЕ", "НА ПАУЗА", "СР. СКОРОСТ", "КАЛОРИИ", "Докосни за контрол",
    "ТЕМПО", "СКОРОСТ", "Изпратено", "Обиколка",
    "ПАУЗА", "ПРОДЪЛЖИ", "КРЪГ", "КРАЙ", "СИГУРЕН?",
    "БЯГАНЕ", "МАРАТОН", "ТРЕЙЛ", "КОЛОЕЗДЕНЕ", "ГРАВЕЛ", "MTB",
    "ПРЕХОД", "ХОДЕНЕ", "СКИ БЯГАНЕ", "СКИ ТУР", "ТРЕНИРОВКА"
  },
  /* 4. Čeština (cs) */
  {
    SB_LANG('c', 's'),
    "Připojeno", "Spusťte cvičení", "v Kratos nebo RUNSTR",
    "Odpojeno", "Otevři SpellboundFit", "v telefonu",
    "VZDÁLENOST", "POZASTAVENO", "PRŮM. RYCHL.", "KALORIE", "Klepni pro ovládání",
    "TEMPO", "RYCHLOST", "Odesláno", "Kolo uloženo",
    "PAUZA", "POKRAČOVAT", "KOLO", "STOP", "POTVRDIT?",
    "BĚH", "MARATON", "TRAIL", "KOLO", "GRAVEL", "MTB",
    "TURISTIKA", "CHŮZE", "BĚŽKY", "SKIALP", "CVIČENÍ"
  },
  /* 5. Dansk (da) */
  {
    SB_LANG('d', 'a'),
    "Forbundet", "Start en træning", "i Kratos eller RUNSTR",
    "Afbrudt", "Åbn SpellboundFit", "på telefonen",
    "DISTANCE", "PÅ PAUSE", "GNS. FART", "KALORIER", "Tryk for styring",
    "TEMPO", "FART", "Sendt", "Omgang",
    "PAUSE", "FORTSÆT", "OMGANG", "STOP", "SIKKER?",
    "LØB", "MARATON", "TRAIL", "CYKLING", "GRAVEL", "MTB",
    "VANDRING", "GANG", "LANGREND", "SKIALP", "TRÆNING"
  },
  /* 6. Deutsch (de) */
  {
    SB_LANG('d', 'e'),
    "Verbunden", "Training starten", "in Kratos oder RUNSTR",
    "Getrennt", "Öffne SpellboundFit", "auf dem Handy",
    "DISTANZ", "PAUSIERT", "Ø TEMPO", "KALORIEN", "Tippen für Steuerung",
    "PACE", "AKTUELL", "Gesendet", "Runde markiert",
    "PAUSE", "WEITER", "RUNDE", "STOPP", "SICHER?",
    "LAUFEN", "MARATHON", "TRAIL", "RAD", "GRAVEL", "MTB",
    "WANDERN", "GEHEN", "LANGLAUF", "SKITOUR", "TRAINING"
  },
  /* 7. Eesti (et) */
  {
    SB_LANG('e', 't'),
    "Ühendatud", "Alusta treeningut", "Kratosis või RUNSTRis",
    "Katkestatud", "Ava SpellboundFit", "telefonis",
    "VAHEMAA", "PAUSIL", "KESK. KIIRUS", "KALORID", "Puuduta juhtimiseks",
    "TEMPO", "KIIRUS", "Saadetud", "Ring märgitud",
    "PAUS", "JÄTKA", "RING", "LÕPETA", "KINDEL?",
    "JOOKS", "MARATON", "MAASTIK", "RATAS", "GRAVEL", "MTB",
    "MATK", "KÕND", "SUUSAT.", "SKIALP", "TREENING"
  },
  /* 8. Ελληνικά (el) */
  {
    SB_LANG('e', 'l'),
    "Συνδεδεμένο", "Ξεκίνα προπόνηση", "σε Kratos ή RUNSTR",
    "Αποσυνδεμένο", "Άνοιξε SpellboundFit", "στο τηλέφωνο",
    "ΑΠΟΣΤΑΣΗ", "ΣΕ ΠΑΥΣΗ", "ΜΕΣΗ ΤΑΧ.", "ΘΕΡΜΙΔΕΣ", "Πάτα για έλεγχο",
    "ΡΥΘΜΟΣ", "ΤΑΧΥΤΗΤΑ", "Εστάλη", "Γύρος",
    "ΠΑΥΣΗ", "ΣΥΝΕΧΕΙΑ", "ΓΥΡΟΣ", "ΤΕΛΟΣ", "ΣΙΓΟΥΡΑ;",
    "ΤΡΕΞΙΜΟ", "ΜΑΡΑΘ.", "TRAIL", "ΠΟΔΗΛΑΤΟ", "GRAVEL", "MTB",
    "ΠΕΖΟΠΟΡΙΑ", "ΒΑΔΙΣΜΑ", "ΣΚΙ", "SKIALP", "ΠΡΟΠΟΝΗΣΗ"
  },
  /* 9. Español (es) */
  {
    SB_LANG('e', 's'),
    "Conectado", "Inicia un entreno", "en Kratos o RUNSTR",
    "Desconectado", "Abre SpellboundFit", "en tu teléfono",
    "DISTANCIA", "EN PAUSA", "VEL. MEDIA", "CALORÍAS", "Toca para controles",
    "RITMO", "ACTUAL", "Enviado", "Vuelta marcada",
    "PAUSA", "SEGUIR", "VUELTA", "PARAR", "¿SEGURO?",
    "CORRER", "MARATÓN", "TRAIL", "BICI", "GRAVEL", "MTB",
    "SENDERO", "CAMINAR", "ESQUÍ", "SKIALP", "ENTRENO"
  },
  /* 10. Français (fr) */
  {
    SB_LANG('f', 'r'),
    "Connecté", "Lancez une séance", "sur Kratos ou RUNSTR",
    "Déconnecté", "Ouvrez SpellboundFit", "sur le téléphone",
    "DISTANCE", "EN PAUSE", "VIT. MOY.", "CALORIES", "Appuyez pour gérer",
    "ALLURE", "VITESSE", "Envoyé", "Tour marqué",
    "PAUSE", "REPRENDRE", "TOUR", "ARRÊT", "SÛR ?",
    "COURSE", "MARATHON", "TRAIL", "VÉLO", "GRAVEL", "VTT",
    "RANDO", "MARCHE", "SKI FOND", "SKI RANDO", "SPORT"
  },
  /* 11. Hrvatski (hr) */
  {
    SB_LANG('h', 'r'),
    "Povezano", "Pokreni trening", "u Kratos ili RUNSTR",
    "Odvojeno", "Otvori SpellboundFit", "na telefonu",
    "UDALJENOST", "PAUZIRANO", "PROS. BRZ.", "KALORIJE", "Dodirni za kontrole",
    "TEMPO", "BRZINA", "Poslano", "Krug zabilježen",
    "PAUZA", "NASTAVI", "KRUG", "STOP", "SIGURNO?",
    "TRČANJE", "MARATON", "TRAIL", "BICIKL", "GRAVEL", "MTB",
    "PLANINAR.", "HODANJE", "SKIJANJE", "SKIALP", "TRENING"
  },
  /* 12. Latviešu (lv) */
  {
    SB_LANG('l', 'v'),
    "Savienots", "Sāc treniņu", "Kratos vai RUNSTR",
    "Atvienots", "Atver SpellboundFit", "tālrunī",
    "DISTANCE", "PAUZĒTS", "VID. ĀTR.", "KALORIJAS", "Pieskaries vadībai",
    "TEMPS", "ĀTRUMS", "Nosūtīts", "Aplis atzīmēts",
    "PAUZE", "TURPINĀT", "APLIS", "BEIGT", "DROŠI?",
    "SKRIEŠANA", "MARATONS", "TAKA", "VELO", "GRAVEL", "MTB",
    "PĀRGĀJ.", "IEŠANA", "SLĒPOŠ.", "SKIALP", "TRENIŅŠ"
  },
  /* 13. Lietuvių (lt) */
  {
    SB_LANG('l', 't'),
    "Prisijungta", "Pradėk treniruotę", "Kratos arba RUNSTR",
    "Atsijungta", "Atverk SpellboundFit", "telefone",
    "ATSTUMAS", "PRISTABDYTA", "VID. GREIT.", "KALORIJOS", "Paliesk valdymui",
    "TEMPAS", "GREITIS", "Išsiųsta", "Ratas pažymėtas",
    "PAUZĖ", "TĘSTI", "RATAS", "BAIGTI", "TIKRAI?",
    "BĖGIMAS", "MARATON.", "BEKELĖ", "DVIRATIS", "GRAVEL", "MTB",
    "ŽYGIS", "ĖJIMAS", "SLIDIN.", "SKIALP", "TRENIRUOTĖ"
  },
  /* 14. Magyar (hu) */
  {
    SB_LANG('h', 'u'),
    "Csatlakozva", "Indíts edzést", "Kratos vagy RUNSTR",
    "Leválasztva", "Nyisd meg: SpellboundFit", "a telefonon",
    "TÁVOLSÁG", "SZÜNETEL", "ÁTL. SEB.", "KALÓRIA", "Érintsd a vezérléshez",
    "TEMPÓ", "SEBESSÉG", "Elküldve", "Kör rögzítve",
    "SZÜNET", "FOLYTATÁS", "KÖR", "STOP", "BIZTOS?",
    "FUTÁS", "MARATON", "TEREP", "KERÉKPÁR", "GRAVEL", "MTB",
    "TÚRA", "SÉTA", "SÍFUTÁS", "SÍTÚRA", "EDZÉS"
  },
  /* 15. Nederlands (nl) */
  {
    SB_LANG('n', 'l'),
    "Verbonden", "Start een training", "in Kratos of RUNSTR",
    "Verbroken", "Open SpellboundFit", "op je telefoon",
    "AFSTAND", "GEPAUZEERD", "GEM. SNELH.", "CALORIEËN", "Tik voor bediening",
    "TEMPO", "SNELHEID", "Verzonden", "Ronde gemarkeerd",
    "PAUZE", "VERDER", "RONDE", "STOP", "ZEKER?",
    "HARDLOPEN", "MARATHON", "TRAIL", "FIETSEN", "GRAVEL", "MTB",
    "WANDELEN", "LOPEN", "LANGLAUF", "SKIALP", "TRAINING"
  },
  /* 16. Polski (pl) */
  {
    SB_LANG('p', 'l'),
    "Połączono", "Rozpocznij trening", "w Kratos lub RUNSTR",
    "Rozłączono", "Otwórz SpellboundFit", "na telefonie",
    "DYSTANS", "PAUZA", "ŚR. PRĘDK.", "KALORIE", "Dotknij, by sterować",
    "TEMPO", "PRĘDKOŚĆ", "Wysłano", "Okrążenie",
    "PAUZA", "WZNÓW", "OKR.", "STOP", "NA PEWNO?",
    "BIEG", "MARATON", "TRAIL", "ROWER", "GRAVEL", "MTB",
    "TREKKING", "CHÓD", "BIEGÓWKI", "SKITOUR", "TRENING"
  },
  /* 17. Português (pt) */
  {
    SB_LANG('p', 't'),
    "Ligado", "Inicia um treino", "no Kratos ou RUNSTR",
    "Desligado", "Abre SpellboundFit", "no telemóvel",
    "DISTÂNCIA", "EM PAUSA", "VEL. MÉDIA", "CALORIAS", "Toca para controlos",
    "RITMO", "ATUAL", "Enviado", "Volta marcada",
    "PAUSA", "RETOMAR", "VOLTA", "PARAR", "CERTEZA?",
    "CORRIDA", "MARATONA", "TRAIL", "CICLISMO", "GRAVEL", "BTT",
    "CAMINH.", "MARCHA", "ESQUI", "SKIALP", "TREINO"
  },
  /* 18. Română (ro) */
  {
    SB_LANG('r', 'o'),
    "Conectat", "Pornește antrenamentul", "în Kratos sau RUNSTR",
    "Deconectat", "Deschide SpellboundFit", "pe telefon",
    "DISTANȚĂ", "ÎN PAUZĂ", "VIT. MEDIE", "CALORII", "Atinge pentru control",
    "RITM", "VITEZĂ", "Trimis", "Tur marcat",
    "PAUZĂ", "REIA", "TUR", "STOP", "SIGUR?",
    "ALERGARE", "MARATON", "TRAIL", "CICLISM", "GRAVEL", "MTB",
    "DRUMEȚIE", "MERS", "SCHI FOND", "SCHI TURĂ", "ANTRENAMENT"
  },
  /* 19. Slovenčina (sk) */
  {
    SB_LANG('s', 'k'),
    "Pripojené", "Spusti cvičenie", "v Kratos alebo RUNSTR",
    "Odpojené", "Otvor SpellboundFit", "v telefóne",
    "VZDIALENOSŤ", "POZASTAVENÉ", "PRIEM. RÝCH.", "KALÓRIE", "Ťukni pre ovládanie",
    "TEMPO", "RÝCHLOSŤ", "Odoslané", "Kolo uložené",
    "PAUZA", "POKRAČOVAŤ", "KOLO", "STOP", "POTVRDIŤ?",
    "BEH", "MARATÓN", "TRAIL", "BICYKEL", "GRAVEL", "MTB",
    "TURISTIKA", "CHÔDZA", "BEŽKY", "SKIALP", "CVIČENIE"
  },
  /* 20. Slovenščina (sl) */
  {
    SB_LANG('s', 'l'),
    "Povezano", "Začni vadbo", "v Kratos ali RUNSTR",
    "Prekinjeno", "Odpri SpellboundFit", "na telefonu",
    "RAZDALJA", "NA PREMORU", "POVP. HITR.", "KALORIJE", "Tapni za nadzor",
    "TEMPO", "HITROST", "Poslano", "Krog označen",
    "PREMOR", "NADALJUJ", "KROG", "STOP", "PREPRIČAN?",
    "TEK", "MARATON", "TRAIL", "KOLO", "GRAVEL", "MTB",
    "POHOD", "HOJA", "TEK NA SMUČ.", "TURNO SMUČ.", "VADBA"
  },
  /* 21. Suomi (fi) */
  {
    SB_LANG('f', 'i'),
    "Yhdistetty", "Aloita harjoitus", "Kratosissa tai RUNSTRissa",
    "Ei yhteyttä", "Avaa SpellboundFit", "puhelimessa",
    "MATKA", "TAUOLLA", "KESKINOPEUS", "KALORIT", "Napauta ohjaimia",
    "TAHTI", "NOPEUS", "Lähetetty", "Kierros merkitty",
    "TAUKO", "JATKA", "KIERROS", "LOPETA", "VARMA?",
    "JUOKSU", "MARATON", "POLKU", "PYÖRÄILY", "GRAVEL", "MTB",
    "VAELLUS", "KÄVELY", "HIIHTO", "SKIALP", "HARJOITUS"
  },
  /* 22. Svenska (sv) */
  {
    SB_LANG('s', 'v'),
    "Ansluten", "Starta en träning", "i Kratos eller RUNSTR",
    "Frånkopplad", "Öppna SpellboundFit", "på telefonen",
    "DISTANS", "PAUSAD", "SNITTFART", "KALORIER", "Tryck för kontroller",
    "TEMPO", "FART", "Skickat", "Varv markerat",
    "PAUSA", "FORTSÄTT", "VARV", "STOPP", "SÄKER?",
    "LÖPNING", "MARATON", "TRAIL", "CYKLING", "GRAVEL", "MTB",
    "VANDRING", "GÅNG", "LÄNGDSKID.", "SKIALP", "TRÄNING"
  },
  /* 23. Русский (ru) */
  {
    SB_LANG('r', 'u'),
    "Подключено", "Начните тренировку", "в Kratos или RUNSTR",
    "Нет связи", "Откройте SpellboundFit", "на телефоне",
    "ДИСТАНЦИЯ", "НА ПАУЗЕ", "СР. СКОР.", "КАЛОРИИ", "Нажмите для управл.",
    "ТЕМП", "СКОРОСТЬ", "Отправлено", "Круг отмечен",
    "ПАУЗА", "ПРОДОЛЖИТЬ", "КРУГ", "СТОП", "ТОЧНО?",
    "БЕГ", "МАРАФОН", "ТРЕЙЛ", "ВЕЛО", "ГРАВЕЛ", "MTB",
    "ПОХОД", "ХОДЬБА", "ЛЫЖИ", "СКИТУР", "ТРЕНИРОВКА"
  },
  /* 24. 中文 (zh) */
  {
    SB_LANG('z', 'h'),
    "已连接", "开始锻炼", "在 Kratos 或 RUNSTR",
    "未连接", "打开 SpellboundFit", "在手机上",
    "距离", "已暂停", "平均速度", "卡路里", "点击打开控制",
    "配速", "速度", "已发送", "已记圈",
    "暂停", "继续", "记圈", "结束", "确认？",
    "跑步", "马拉松", "越野跑", "骑行", "砾石", "山地车",
    "徒步", "步行", "越野滑雪", "登山滑雪", "锻炼"
  },
  /* 25. 日本語 (ja) */
  {
    SB_LANG('j', 'a'),
    "接続済み", "ワークアウトを開始", "Kratos または RUNSTR",
    "未接続", "SpellboundFit を開く", "スマートフォンで",
    "距離", "一時停止中", "平均速度", "カロリー", "タップで操作",
    "ペース", "速度", "送信済み", "ラップ記録",
    "一時停止", "再開", "ラップ", "終了", "確認？",
    "ラン", "マラソン", "トレイル", "バイク", "グラベル", "MTB",
    "ハイク", "ウォーク", "クロカン", "山スキー", "運動"
  },
};

static inline const kratos_strings_t *kratos_select_lang(i32 code) {
  u32 count = (u32)(sizeof(KRATOS_LANGS) / sizeof(KRATOS_LANGS[0]));
  for (u32 i = 0; i < count; i++) {
    if (KRATOS_LANGS[i].code == code) {
      return &KRATOS_LANGS[i];
    }
  }
  return &KRATOS_LANGS[0];
}

#endif
