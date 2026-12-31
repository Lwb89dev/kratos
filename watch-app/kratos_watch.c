/* Kratos / RUNSTR Watch App for SpellboundOS (API level 2).
 *
 * Displays live workout telemetry from Kratos or RUNSTR via the encrypted
 * SpellboundFit companion link: distance, average speed, calories burned,
 * elapsed time, pace, elevation gain, and heart rate, plus wrist controls
 * (Pause/Resume, Lap, Stop with two-tap confirmation).
 *
 * Pure freestanding C (no libc, no Google dependencies, no timers at idle).
 */
#include "spellbound.h"
#include "kratos_i18n.h"

#define BLACK      0x000000ffu
#define SURFACE    0x14141affu
#define SURFACE2   0x1f1f29ffu
#define BORDER     0x2e2e3dffu
#define WHITE      0xffffffffu
#define GREY       0x9a9aa2ffu
#define DIM        0x646470ffu
#define GREEN      0x22c55effu
#define AMBER      0xf59e0bffu
#define RED        0xef4444ffu
#define RED_BG     0x5c1818ffu
#define VIOLET     0xa855f7ffu
#define VIOLET_BG  0x2b1847ffu
#define CAL_COLOR  0xfb923cffu

static sb_workout_t wk;
static i32 wk_status;      /* 1 = active, 0 = connected/idle, -1 = disconnected */
static const kratos_strings_t *L;
static i32 page;           /* 0 = stats overview, 1 = details & controls */
static i32 drag_accum;
static i32 stop_armed;     /* 1 = second tap confirms STOP */
static i64 stop_armed_at;
static i32 flash_cmd;      /* last command sent for subtle feedback */
static i64 flash_until;

static u32 fade(u32 rgba, u32 alpha) { return (rgba & 0xffffff00u) | (alpha & 0xffu); }

/* Draws text scaled down automatically if a translation is wider than max_w. */
static void draw_fitted(float x, float y, const char *s, i32 max_size, i32 min_size,
                        float max_w, i32 style, u32 rgba) {
  u32 len = sb_strlen(s);
  i32 sz = max_size;
  while (sz > min_size && sb_text_width(s, len, sz, style) > max_w) {
    sz -= 2;
  }
  if (sz < min_size) sz = min_size;
  sb_text(x, y, s, len, sz, style, rgba);
}

static u32 append_str(char *dst, u32 pos, const char *s) {
  while (*s) dst[pos++] = *s++;
  dst[pos] = 0;
  return pos;
}

static u32 append_u32(char *dst, u32 pos, u32 v) {
  char tmp[12];
  u32 n = 0;
  do { tmp[n++] = (char)('0' + (v % 10u)); v /= 10u; } while (v);
  while (n) dst[pos++] = tmp[--n];
  dst[pos] = 0;
  return pos;
}

static u32 append_2d(char *dst, u32 pos, u32 v) {
  dst[pos++] = (char)('0' + (v / 10u) % 10u);
  dst[pos++] = (char)('0' + v % 10u);
  dst[pos] = 0;
  return pos;
}

/* Formats v_x100 with 2 decimals (e.g. 642 -> "6.42"). */
static void fmt_dec2(char *out, u32 v_x100) {
  u32 whole = v_x100 / 100u;
  u32 frac = v_x100 % 100u;
  u32 p = append_u32(out, 0, whole);
  out[p++] = '.';
  append_2d(out, p, frac);
}

/* Formats v_x100 with 1 decimal (e.g. 1188 -> "11.9"). */
static void fmt_dec1(char *out, u32 v_x100) {
  u32 tenths = (v_x100 + 5u) / 10u;
  u32 whole = tenths / 10u;
  u32 frac = tenths % 10u;
  u32 p = append_u32(out, 0, whole);
  out[p++] = '.';
  out[p++] = (char)('0' + frac);
  out[p] = 0;
}

static void fmt_duration(char *out, u32 sec) {
  u32 h = sec / 3600u;
  u32 m = (sec % 3600u) / 60u;
  u32 s = sec % 60u;
  u32 p = 0;
  if (h > 0u) {
    p = append_u32(out, p, h);
    out[p++] = ':';
    p = append_2d(out, p, m);
    out[p++] = ':';
    append_2d(out, p, s);
  } else {
    p = append_u32(out, p, m);
    out[p++] = ':';
    append_2d(out, p, s);
  }
}

static void fmt_pace(char *out, u32 pace_sec_km, i32 imperial) {
  if (pace_sec_km == 0u || pace_sec_km > 5999u) {
    append_str(out, 0, "--:--");
    return;
  }
  u32 sec = imperial ? (u32)((u64)pace_sec_km * 16093u / 10000u) : pace_sec_km;
  u32 m = sec / 60u;
  u32 s = sec % 60u;
  u32 p = append_u32(out, 0, m);
  out[p++] = ':';
  append_2d(out, p, s);
}

/* Sports on foot are told by their pace, the others by their speed. */
static i32 on_foot(u32 sport) {
  return sport == SB_SPORT_RUNNING || sport == SB_SPORT_MARATHON || sport == SB_SPORT_TRAIL ||
         sport == SB_SPORT_HIKING || sport == SB_SPORT_WALKING;
}

/* Average speed in the wearer's unit. */
static void fmt_avg_speed(char *out, i32 imperial) {
  fmt_dec1(out, imperial ? (u32)(((u64)wk.avg_speed_x100 * 62137u + 50000u) / 100000u)
                         : wk.avg_speed_x100);
}

static const char *sport_label(u32 sport) {
  switch (sport) {
    case SB_SPORT_RUNNING:    return L->sport_running;
    case SB_SPORT_MARATHON:   return L->sport_marathon;
    case SB_SPORT_TRAIL:      return L->sport_trail;
    case SB_SPORT_CYCLING:    return L->sport_cycling;
    case SB_SPORT_GRAVEL:     return L->sport_gravel;
    case SB_SPORT_MTB:        return L->sport_mtb;
    case SB_SPORT_HIKING:     return L->sport_hiking;
    case SB_SPORT_WALKING:    return L->sport_walking;
    case SB_SPORT_NORDIC_SKI: return L->sport_nordic;
    case SB_SPORT_SKIALP:     return L->sport_skialp;
    default:                  return L->sport_workout;
  }
}

static void refresh_stats(void) {
  sb_workout_t next;
  memset(&next, 0, sizeof next);
  i32 st = sb_workout_stats(&next, (u32)sizeof next);
  wk_status = st;
  if (st >= 0) {
    wk = next;
  } else {
    memset(&wk, 0, sizeof wk);
  }
  if (st == 1 && !(wk.flags & SB_WK_PAUSED)) {
    sb_stay_lit(30);
  }
}

static void set_page(i32 next_page) {
  if (next_page < 0) next_page = 0;
  if (next_page > 1) next_page = 1;
  if (next_page == page) return;
  page = next_page;
  stop_armed = 0;
  sb_save_i32("page", page);
  sb_vibrate(SB_TICK);
  sb_redraw();
}

static void send_cmd(i32 cmd) {
  if (sb_workout_cmd(cmd)) {
    flash_cmd = cmd;
    flash_until = sb_uptime() + 1800;
    sb_vibrate(cmd == SB_WK_CMD_STOP ? SB_DONE : SB_TICK);
    sb_timer(1900);
  }
  sb_redraw();
}

void sb_start(void) {
  L = kratos_select_lang(sb_lang());
  page = sb_load_i32("page", 0);
  if (page < 0 || page > 1) page = 0;
  refresh_stats();
}

static void handle_controls_tap(i32 x, i32 y) {
  i32 paused = (wk.flags & SB_WK_PAUSED) != 0;
  /* Primary button: Pause / Resume (x: 88..368, y: 214..298) */
  if (x >= 80 && x <= 376 && y >= 210 && y <= 302) {
    stop_armed = 0;
    send_cmd(paused ? SB_WK_CMD_RESUME : SB_WK_CMD_PAUSE);
    return;
  }
  /* Left secondary button: Lap (x: 80..222, y: 312..392) */
  if (x >= 72 && x <= 224 && y >= 310 && y <= 396) {
    stop_armed = 0;
    send_cmd(SB_WK_CMD_LAP);
    return;
  }
  /* Right secondary button: Stop with two-tap confirmation (x: 232..376, y: 312..392) */
  if (x >= 232 && x <= 384 && y >= 310 && y <= 396) {
    i64 now = sb_uptime();
    if (stop_armed && (now - stop_armed_at) <= 4000) {
      stop_armed = 0;
      send_cmd(SB_WK_CMD_STOP);
    } else {
      stop_armed = 1;
      stop_armed_at = now;
      sb_vibrate(SB_TICK);
      sb_timer(4100);
      sb_redraw();
    }
    return;
  }
  /* Tap near top switches back to live stats page */
  if (y < 110) {
    set_page(0);
  }
}

void sb_event(i32 kind, i32 a, i32 b) {
  switch (kind) {
    case SB_WORKOUT_UPDATE:
      refresh_stats();
      sb_redraw();
      break;
    case SB_RESUME:
      stop_armed = 0;
      refresh_stats();
      sb_redraw();
      break;
    case SB_PAUSE:
      stop_armed = 0;
      sb_timer(0);
      sb_stay_lit(0);
      break;
    case SB_TIMER:
      if (stop_armed && (sb_uptime() - stop_armed_at) >= 4000) {
        stop_armed = 0;
      }
      if (flash_cmd && sb_uptime() >= flash_until) {
        flash_cmd = 0;
      }
      sb_redraw();
      break;
    case SB_CROWN:
      if (wk_status == 1) {
        if (a > 12) set_page(1);
        else if (a < -12) set_page(0);
      }
      break;
    case SB_DRAG:
      if (wk_status == 1) {
        drag_accum += b;
        if (drag_accum <= -45) { drag_accum = 0; set_page(1); }
        else if (drag_accum >= 45) { drag_accum = 0; set_page(0); }
      }
      break;
    case SB_DRAG_END:
      drag_accum = 0;
      break;
    case SB_TAP:
      if (wk_status != 1) {
        refresh_stats();
        sb_vibrate(SB_TICK);
        sb_redraw();
        break;
      }
      if (page == 0) {
        if (b >= 340) {
          set_page(1);
        } else {
          refresh_stats();
          sb_redraw();
        }
      } else {
        handle_controls_tap(a, b);
      }
      break;
  }
}

static void draw_page_dots(i32 active_page, u32 accent) {
  sb_circle(SB_MID - 10.0f, 424.0f, 4.5f, active_page == 0 ? accent : DIM);
  sb_circle(SB_MID + 10.0f, 424.0f, 4.5f, active_page == 1 ? accent : DIM);
}

static void draw_idle_or_disconnected(u32 accent) {
  i32 connected = wk_status == 0;
  u32 ring_col = connected ? fade(accent, 90) : fade(RED, 85);
  sb_ring(SB_MID, SB_MID, 222, 4, 0, 360, ring_col);

  /* Brand pill */
  sb_rect(122, 54, 212, 34, 17, VIOLET_BG);
  sb_puts(SB_MID, 71, "KRATOS · RUNSTR", 18, SB_BOLD | SB_CENTER, VIOLET);

  /* Status indicator dot */
  sb_circle(SB_MID, 148, 22, fade(connected ? GREEN : RED, 45));
  sb_circle(SB_MID, 148, 10, connected ? GREEN : RED);

  if (connected) {
    draw_fitted(SB_MID, 206, L->connected, 34, 22, 340.0f, SB_BOLD | SB_CENTER, WHITE);
    draw_fitted(SB_MID, 250, L->start_1, 24, 16, 360.0f, SB_MEDIUM | SB_CENTER, GREY);
    draw_fitted(SB_MID, 280, L->start_2, 24, 16, 340.0f, SB_MEDIUM | SB_CENTER, GREY);
  } else {
    draw_fitted(SB_MID, 206, L->disconnected, 34, 22, 340.0f, SB_BOLD | SB_CENTER, WHITE);
    draw_fitted(SB_MID, 250, L->open_1, 24, 16, 360.0f, SB_MEDIUM | SB_CENTER, GREY);
    draw_fitted(SB_MID, 280, L->open_2, 24, 16, 340.0f, SB_MEDIUM | SB_CENTER, GREY);
  }

  /* Bottom bar: watch heart rate & battery */
  char footer[40];
  u32 p = 0;
  i32 hr = sb_heart_rate();
  i32 bat = sb_battery();
  if (hr > 0) {
    p = append_u32(footer, p, (u32)hr);
    p = append_str(footer, p, " bpm");
  }
  if (bat >= 0) {
    if (p > 0) p = append_str(footer, p, "  ·  ");
    p = append_u32(footer, p, (u32)bat);
    p = append_str(footer, p, "%");
  }
  if (p > 0) {
    sb_puts(SB_MID, 356, footer, 22, SB_MEDIUM | SB_CENTER | SB_TABULAR, DIM);
  }
}

static void draw_active_overview(u32 accent) {
  i32 paused = (wk.flags & SB_WK_PAUSED) != 0;
  i32 imperial = (wk.flags & SB_WK_IMPERIAL) != 0;
  i32 is_runstr = (wk.flags & SB_WK_RUNSTR) != 0;
  u32 status_col = paused ? AMBER : GREEN;

  /* Outer status ring */
  sb_ring(SB_MID, SB_MID, 223, 5, 0, 360, fade(paused ? AMBER : accent, 180));

  /* Header: source + sport + live/paused dot (positioned dynamically with text width) */
  char hdr[64];
  u32 hp = append_str(hdr, 0, is_runstr ? "RUNSTR · " : "KRATOS · ");
  append_str(hdr, hp, sport_label(wk.sport));
  i32 hdr_sz = 20;
  u32 hdr_len = sb_strlen(hdr);
  while (hdr_sz > 14 && sb_text_width(hdr, hdr_len, hdr_sz, SB_BOLD) > 224.0f) {
    hdr_sz -= 2;
  }
  float hdr_w = sb_text_width(hdr, hdr_len, hdr_sz, SB_BOLD);
  float hdr_start = SB_MID - (hdr_w + 18.0f) * 0.5f;
  sb_circle(hdr_start + 5.0f, 62.0f, 5.5f, status_col);
  sb_text(hdr_start + 18.0f, 62.0f, hdr, hdr_len, hdr_sz, SB_BOLD | SB_LEFT, paused ? AMBER : VIOLET);

  /* HERO 1: Distance (km or mi) */
  u32 dist_x100 = imperial
      ? (u32)(((u64)wk.distance_m * 62137u + 500000u) / 1000000u)
      : (wk.distance_m + 5u) / 10u;
  char dist_str[20];
  fmt_dec2(dist_str, dist_x100);
  const char *dist_unit = imperial ? "mi" : "km";

  draw_fitted(SB_MID, 102, L->distance, 16, 12, 240.0f, SB_SEMIBOLD | SB_CENTER, GREY);
  float dist_w = sb_text_width(dist_str, sb_strlen(dist_str), 72, SB_BOLD | SB_TABULAR);
  float unit_w = sb_text_width(dist_unit, sb_strlen(dist_unit), 26, SB_SEMIBOLD);
  float total_w = dist_w + 8.0f + unit_w;
  float x_start = SB_MID - total_w * 0.5f;
  sb_puts(x_start, 148, dist_str, 72, SB_BOLD | SB_LEFT | SB_TABULAR, WHITE);
  sb_puts(x_start + dist_w + 8.0f, 162, dist_unit, 26, SB_SEMIBOLD | SB_LEFT, GREY);

  /* Elapsed duration + paused pill */
  char dur_str[24];
  fmt_duration(dur_str, wk.duration_sec);
  if (paused) {
    char pstr[48];
    u32 pp = append_str(pstr, 0, dur_str);
    pp = append_str(pstr, pp, "  ·  ");
    append_str(pstr, pp, L->paused);
    draw_fitted(SB_MID, 202, pstr, 24, 16, 360.0f, SB_SEMIBOLD | SB_CENTER | SB_TABULAR, AMBER);
  } else {
    sb_puts(SB_MID, 202, dur_str, 26, SB_MEDIUM | SB_CENTER | SB_TABULAR, GREY);
  }

  /* HERO 2 & 3: Two side-by-side stat cards (Avg Speed + Calories Burned) */
  /* Left card: average pace on foot, average speed otherwise (the other is on page 2) */
  i32 foot = on_foot(wk.sport);
  char main_str[16];
  if (foot) fmt_pace(main_str, wk.pace_sec_km, imperial);
  else fmt_avg_speed(main_str, imperial);
  sb_rect(54, 230, 168, 114, 22, SURFACE);
  draw_fitted(138, 252, foot ? L->pace : L->avg_speed, 15, 11, 152.0f, SB_SEMIBOLD | SB_CENTER, GREY);
  sb_puts(138, 290, main_str, 38, SB_BOLD | SB_CENTER | SB_TABULAR, WHITE);
  sb_puts(138, 324, foot ? (imperial ? "/mi" : "/km") : (imperial ? "mph" : "km/h"), 18,
          SB_MEDIUM | SB_CENTER, accent);

  /* Right card: Calories Burned */
  sb_rect(234, 230, 168, 114, 22, SURFACE);
  draw_fitted(318, 252, L->calories, 15, 11, 152.0f, SB_SEMIBOLD | SB_CENTER, GREY);
  char cal_str[16];
  append_u32(cal_str, 0, wk.calories_kcal);
  sb_puts(318, 290, cal_str, 38, SB_BOLD | SB_CENTER | SB_TABULAR, CAL_COLOR);
  sb_puts(318, 324, "kcal", 18, SB_MEDIUM | SB_CENTER, GREY);

  /* Footer: Heart Rate (phone or watch sensor) + Controls cue */
  i32 hr = (wk.flags & SB_WK_HAS_HR) && wk.hr_bpm > 0 ? (i32)wk.hr_bpm : sb_heart_rate();
  if (hr > 0) {
    char hr_str[24];
    u32 p = append_u32(hr_str, 0, (u32)hr);
    append_str(hr_str, p, " bpm");
    sb_puts(SB_MID, 382, hr_str, 24, SB_SEMIBOLD | SB_CENTER | SB_TABULAR, WHITE);
  } else {
    draw_fitted(SB_MID, 382, L->tap_controls, 20, 14, 290.0f, SB_MEDIUM | SB_CENTER, DIM);
  }

  draw_page_dots(0, accent);
}

static void draw_active_controls(u32 accent) {
  i32 paused = (wk.flags & SB_WK_PAUSED) != 0;
  i32 imperial = (wk.flags & SB_WK_IMPERIAL) != 0;
  i32 is_runstr = (wk.flags & SB_WK_RUNSTR) != 0;

  sb_ring(SB_MID, SB_MID, 223, 4, 0, 360, fade(paused ? AMBER : accent, 120));
  sb_puts(SB_MID, 62, is_runstr ? "RUNSTR" : "KRATOS", 20, SB_BOLD | SB_CENTER, VIOLET);

  /* Secondary metrics strip: Pace or Average Speed, Current Speed, Elevation D+ */
  char other_str[16], cur_str[16], elev_str[16];
  i32 foot = on_foot(wk.sport);
  if (foot) fmt_avg_speed(other_str, imperial);
  else fmt_pace(other_str, wk.pace_sec_km, imperial);
  u32 cur_spd_x100 = imperial
      ? (u32)(((u64)wk.cur_speed_x100 * 62137u + 50000u) / 100000u)
      : wk.cur_speed_x100;
  fmt_dec1(cur_str, cur_spd_x100);
  u32 elev = imperial ? (u32)(((u64)wk.elev_gain_m * 3281u + 500u) / 1000u) : wk.elev_gain_m;
  u32 ep = append_str(elev_str, 0, "+");
  ep = append_u32(elev_str, ep, elev);
  append_str(elev_str, ep, imperial ? "ft" : "m");

  draw_fitted(114, 114, foot ? L->avg_speed : L->pace, 14, 10, 96.0f, SB_SEMIBOLD | SB_CENTER, GREY);
  sb_puts(114, 144, other_str, 26, SB_BOLD | SB_CENTER | SB_TABULAR, WHITE);

  draw_fitted(228, 114, L->cur_speed, 14, 10, 96.0f, SB_SEMIBOLD | SB_CENTER, GREY);
  sb_puts(228, 144, cur_str, 26, SB_BOLD | SB_CENTER | SB_TABULAR, WHITE);

  sb_puts(342, 114, "D+", 14, SB_SEMIBOLD | SB_CENTER, GREY);
  sb_puts(342, 144, elev_str, 26, SB_BOLD | SB_CENTER | SB_TABULAR, WHITE);

  /* Command confirmation banner if just pressed */
  if (flash_cmd && sb_uptime() < flash_until) {
    const char *msg = flash_cmd == SB_WK_CMD_LAP ? L->lap_marked : L->cmd_sent;
    draw_fitted(SB_MID, 184, msg, 18, 13, 300.0f, SB_SEMIBOLD | SB_CENTER, GREEN);
  }

  /* Primary control button: Pause / Resume (280 x 84) */
  u32 primary_col = paused ? GREEN : accent;
  sb_rect(88, 214, 280, 84, 42, primary_col);
  draw_fitted(SB_MID, 256, paused ? L->resume_btn : L->pause_btn, 28, 18, 248.0f, SB_BOLD | SB_CENTER, BLACK);

  /* Secondary control row: Lap (left) & Stop (right) */
  sb_rect(84, 314, 136, 76, 38, SURFACE2);
  draw_fitted(152, 352, L->lap_btn, 24, 15, 116.0f, SB_BOLD | SB_CENTER, WHITE);

  sb_rect(236, 314, 136, 76, 38, stop_armed ? RED : RED_BG);
  draw_fitted(304, 352, stop_armed ? L->confirm_btn : L->stop_btn,
              stop_armed ? 20 : 24, 14, 116.0f, SB_BOLD | SB_CENTER, WHITE);

  draw_page_dots(1, accent);
}

void sb_frame(void) {
  u32 accent = sb_accent();
  sb_clear(BLACK);
  if (wk_status != 1) {
    draw_idle_or_disconnected(accent);
    return;
  }
  if (page == 0) {
    draw_active_overview(accent);
  } else {
    draw_active_controls(accent);
  }
}
