"use strict";

// 순위표: 사람 플레이어의 하루(KST)별 전적과 생존전 최고 기록을 datas/leaderboard.json 에 남긴다.
// 이름은 인증이 없는 닉네임이라 "같은 이름 = 같은 사람"으로 친다(가벼운 캐주얼 순위표).
// 봇(AI_)과 이름 없는 사람은 기록하지 않는다.

const fs = require("fs");
const path = require("path");
const config = require("./config");

const filePath = path.join(__dirname, "datas", "leaderboard.json");

let data = { days: {}, survival: [] };
try {
  if (fs.existsSync(filePath)) {
    const loaded = JSON.parse(fs.readFileSync(filePath, "utf8"));
    if (loaded && typeof loaded === "object") {
      Object.keys(loaded.days || {}).forEach(function (day) {
        data.days[day] = Object.assign(Object.create(null), loaded.days[day]);
      });
      data.survival = Array.isArray(loaded.survival) ? loaded.survival : [];
    }
  }
} catch (error) {
  console.error("leaderboard load failed, starting fresh:", error.message);
}

let dirty = false;
let cached = null; // 마지막으로 만든 스냅샷(바뀔 때만 다시 만든다)

function kstDay(offsetDays) {
  const t = new Date(Date.now() + 9 * 3600 * 1000 - (offsetDays || 0) * 86400 * 1000);
  return t.toISOString().slice(0, 10);
}

function cleanName(name) {
  if (typeof name !== "string") {
    return "";
  }
  return name.replace(/[<>&"]/g, "").replace(/\s+/g, " ").trim().slice(0, config.NAME_MAX_LENGTH);
}

function isRecordable(player) {
  return player && typeof player.id === "string" && player.id.indexOf("USER_") === 0 && cleanName(player.name) !== "";
}

function entry(name) {
  const day = kstDay(0);
  if (!data.days[day]) {
    // 닉네임이 그대로 키가 된다. "__proto__" 같은 이름이 물려받은 속성으로 읽히지 않게 빈 객체를 쓴다.
    data.days[day] = Object.create(null);
    prune();
  }
  if (!data.days[day][name]) {
    data.days[day][name] = { kills: 0, deaths: 0, monsters: 0, bestStreak: 0, wins: 0, rounds: 0 };
  }
  return data.days[day][name];
}

function touch() {
  dirty = true;
  cached = null;
}

function prune() {
  const keep = {};
  for (let i = 0; i < config.LEADERBOARD_KEEP_DAYS; i++) {
    keep[kstDay(i)] = true;
  }
  Object.keys(data.days).forEach(function (day) {
    if (!keep[day]) {
      delete data.days[day];
    }
  });
}

// 사람이 사람/봇을 쓰러뜨림
function recordKill(player, streak) {
  if (!isRecordable(player)) {
    return;
  }
  const e = entry(cleanName(player.name));
  e.kills++;
  e.bestStreak = Math.max(e.bestStreak, streak || 0);
  touch();
}

function recordMonsterKill(player, streak) {
  if (!isRecordable(player)) {
    return;
  }
  const e = entry(cleanName(player.name));
  e.monsters++;
  e.bestStreak = Math.max(e.bestStreak, streak || 0);
  touch();
}

function recordDeath(player) {
  if (!isRecordable(player)) {
    return;
  }
  entry(cleanName(player.name)).deaths++;
  touch();
}

// 라운드 끝: 참가한 사람마다 판 수, 우승자에게 승리
function recordRound(players, winner) {
  players.forEach(function (player) {
    if (isRecordable(player)) {
      const e = entry(cleanName(player.name));
      e.rounds++;
      if (winner && winner.id === player.id) {
        e.wins++;
      }
    }
  });
  touch();
}

// 생존전 기록(팀): 버틴 웨이브 수와 함께한 사람 이름
function recordSurvival(wave, players) {
  const names = players.filter(isRecordable).map(function (p) {
    return cleanName(p.name);
  });
  if (wave <= 0 || names.length === 0) {
    return;
  }
  data.survival.push({ wave: wave, names: names.slice(0, 6), date: kstDay(0) });
  data.survival.sort(function (a, b) {
    return b.wave - a.wave || (a.date < b.date ? 1 : -1);
  });
  data.survival = data.survival.slice(0, 20);
  touch();
}

function score(e) {
  // 순위 점수: 킬 + 해골 처치 절반. 같으면 데스가 적은 쪽.
  return e.kills + e.monsters * 0.5;
}

function ranking(days) {
  const sum = Object.create(null);
  days.forEach(function (day) {
    const d = data.days[day] || {};
    Object.keys(d).forEach(function (name) {
      const s = sum[name] || (sum[name] = { name: name, kills: 0, deaths: 0, monsters: 0, bestStreak: 0, wins: 0, rounds: 0 });
      const e = d[name];
      s.kills += e.kills;
      s.deaths += e.deaths;
      s.monsters += e.monsters;
      s.wins += e.wins;
      s.rounds += e.rounds;
      s.bestStreak = Math.max(s.bestStreak, e.bestStreak);
    });
  });
  return Object.values(sum)
    .filter(function (s) {
      return s.kills + s.monsters > 0;
    })
    .sort(function (a, b) {
      return score(b) - score(a) || a.deaths - b.deaths;
    })
    .slice(0, config.LEADERBOARD_TOP);
}

function snapshot() {
  if (!cached) {
    const week = [];
    for (let i = 0; i < 7; i++) {
      week.push(kstDay(i));
    }
    cached = {
      today: ranking([kstDay(0)]),
      week: ranking(week),
      survival: data.survival.slice(0, 5),
    };
  }
  return cached;
}

function save() {
  if (!dirty) {
    return;
  }
  dirty = false;
  fs.writeFile(filePath + ".tmp", JSON.stringify(data), function (err) {
    if (err) {
      console.error("leaderboard save failed:", err.message);
      return;
    }
    fs.rename(filePath + ".tmp", filePath, function (renameErr) {
      if (renameErr) {
        console.error("leaderboard rename failed:", renameErr.message);
      }
    });
  });
}

setInterval(save, 10 * 1000).unref();

module.exports = {
  cleanName,
  recordKill,
  recordMonsterKill,
  recordDeath,
  recordRound,
  recordSurvival,
  snapshot,
  save,
};
