"use strict";

// 라운드 시스템(주기적 우승자 발표 + 전적 리셋)과 킬스트릭 공지를 담당한다.
// 공지는 문자열이 아니라 server_notice(key + params)로 보내고,
// 클라이언트(locale_class.js)가 사용자의 언어 설정에 맞춰 렌더링한다.

const config = require("./config");
const state = require("./state");
const net = require("./net");
const mapHelper = require("./map-helper");
const leaderboard = require("./leaderboard");
const botChat = require("./bot-chat");

let roundEndTime = Date.now() + config.ROUND_DURATION;
let roundInfoTickCounter = 0;
let mapRotationIndex = 0;
let modeRotationIndex = 0;
let survivalWave = 0; // 생존전: 지금까지 전멸시킨 웨이브 수(monsters 가 알려 준다)

function getMode() {
  return config.MODE_ROTATION[modeRotationIndex];
}

function setSurvivalWave(wave) {
  survivalWave = wave;
}

function getSurvivalWave() {
  return survivalWave;
}

function durationFor(mode) {
  return mode === "survival" ? config.SURVIVAL_ROUND_DURATION : config.ROUND_DURATION;
}

// 새 라운드 시작(맵 교체 후)에 호출할 훅. monsters 가 생존전 웨이브를 시작하는 데 쓴다.
const roundStartCallbacks = [];
function onRoundStart(callback) {
  roundStartCallbacks.push(callback);
}

// 라운드 종료(맵 교체 후)에 호출할 훅. ai/items 와의 순환 의존을 피하기 위해
// server.js 가 등록한다 (AI 리스폰, 아이템 재배치 등)
const roundEndCallbacks = [];
function onRoundEnd(callback) {
  roundEndCallbacks.push(callback);
}

function getDisplayName(player) {
  return player.name && player.name.trim() ? player.name : player.id;
}

// 킬 발생 시 킬스트릭 달성/저지 공지 (combat.applyDamage 에서 호출)
function announceKill(killer, victim, victimStreak) {
  killer.roundBestStreak = Math.max(killer.roundBestStreak || 0, killer.streak || 0);
  if (config.KILLSTREAK_MILESTONES.indexOf(killer.streak) >= 0) {
    net.sendServerNotice("killstreak", {
      name: getDisplayName(killer),
      streak: killer.streak,
    });
    botChat.onStreak(killer, killer.streak);
  }
  // 3연속 킬 이상이던 플레이어가 처치되면 저지 공지
  if (victimStreak >= 3) {
    net.sendServerNotice("streak_stopped", {
      killer: getDisplayName(killer),
      victim: getDisplayName(victim),
      streak: victimStreak,
    });
  }
}

function getRemainMs() {
  return Math.max(0, roundEndTime - Date.now());
}

function getRoundInfo() {
  return {
    remainMs: getRemainMs(),
    map: mapHelper.getActiveMapName(),
    mode: getMode(),
    wave: survivalWave,
  };
}

function broadcastRoundInfo() {
  net.sendAll("round_info", getRoundInfo());
}

// 사람마다 이번 판 결과(순위·킬·데스·최고 연속 킬, 상위 3명, 다음 판 안내)를 보낸다
function sendRoundResults(everyone, mode, nextMap, nextMode) {
  const ranked = everyone.slice().sort(function (a, b) {
    return b.kill - a.kill || a.death - b.death;
  });
  const top = ranked.slice(0, 3).map(function (p) {
    return { name: getDisplayName(p), kill: p.kill, death: p.death, bot: p.id.indexOf("AI_") === 0 };
  });
  state.forEachPlayer(state.clients, function (client) {
    if (!client.spawned) {
      return;
    }
    net.sendTo(client, "round_result", {
      mode: mode,
      map: mapHelper.getActiveMapName(),
      wave: survivalWave,
      rank: ranked.indexOf(client) + 1,
      players: ranked.length,
      kill: client.kill,
      death: client.death,
      bestStreak: client.roundBestStreak || 0,
      top: top,
      nextMap: nextMap,
      nextMode: nextMode,
    });
  });
}

function endRound() {
  const mode = getMode();
  const everyone = [];
  state.forEachPlayer(state.clients, function (client) {
    if (client.spawned) {
      everyone.push(client);
    }
  });
  state.forEachPlayer(state.aiPlayers, function (bot) {
    everyone.push(bot);
  });
  let winner = undefined;
  everyone.forEach(function (player) {
    if (!winner || player.kill > winner.kill) {
      winner = player;
    }
  });

  if (mode === "survival") {
    net.sendServerNotice("survival_end", { wave: survivalWave });
    leaderboard.recordSurvival(survivalWave, everyone);
    botChat.onSurvivalEnd(survivalWave);
  } else if (winner && winner.kill > 0) {
    net.sendServerNotice("round_end_winner", {
      name: getDisplayName(winner),
      kill: winner.kill,
      death: winner.death,
    });
    botChat.onRoundEnd(winner);
  } else {
    net.sendServerNotice("round_end", {});
    botChat.onRoundEnd(undefined);
  }
  leaderboard.recordRound(everyone, mode === "survival" ? undefined : winner);

  const nextMap = config.MAP_ROTATION[(mapRotationIndex + 1) % config.MAP_ROTATION.length];
  const nextMode = config.MODE_ROTATION[(modeRotationIndex + 1) % config.MODE_ROTATION.length];
  sendRoundResults(everyone, mode, nextMap, nextMode);

  function resetRecord(player) {
    player.kill = 0;
    player.death = 0;
    player.streak = 0;
    player.roundBestStreak = 0;
    net.sendAll("user_kill", { id: player.id, kill: 0 });
    net.sendAll("user_death", { id: player.id, death: 0 });
  }
  state.forEachPlayer(state.clients, resetRecord);
  state.forEachPlayer(state.aiPlayers, resetRecord);

  // 다음 맵·모드로 교체 후 훅 실행 (AI 리스폰, 아이템 재배치, 몬스터 정리).
  // 클라이언트는 직후의 round_info 브로드캐스트로 새 맵을 알고 스스로 리스폰한다.
  mapRotationIndex = (mapRotationIndex + 1) % config.MAP_ROTATION.length;
  modeRotationIndex = (modeRotationIndex + 1) % config.MODE_ROTATION.length;
  survivalWave = 0;
  mapHelper.setActiveMap(nextMap);
  net.sendServerNotice("map_changed", { name: nextMap });
  for (let i = 0; i < roundEndCallbacks.length; i++) {
    roundEndCallbacks[i]();
  }

  if (getMode() === "survival") {
    net.sendServerNotice("survival_start", { minutes: config.SURVIVAL_ROUND_DURATION / 60000 });
    botChat.onSurvivalStart();
  } else {
    net.sendServerNotice("round_start", {
      minutes: config.ROUND_DURATION / 60000,
    });
  }
  for (let i = 0; i < roundStartCallbacks.length; i++) {
    roundStartCallbacks[i](getMode());
  }
}

// 라운드 타이머 시작. 10초마다 남은 시간을 동기화한다
// (사이사이는 클라이언트가 로컬로 카운트다운)
function start() {
  setInterval(function () {
    if (Date.now() >= roundEndTime) {
      endRound();
      roundEndTime = Date.now() + durationFor(getMode());
      roundInfoTickCounter = 0;
      broadcastRoundInfo();
      return;
    }
    if (++roundInfoTickCounter >= 10) {
      roundInfoTickCounter = 0;
      broadcastRoundInfo();
    }
  }, 1000);
}

module.exports = {
  start,
  getRemainMs,
  getRoundInfo,
  getMode,
  setSurvivalWave,
  getSurvivalWave,
  announceKill,
  onRoundEnd,
  onRoundStart,
  broadcastRoundInfo,
};
