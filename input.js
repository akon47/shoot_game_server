"use strict";

// 클라이언트가 보낸 값을 게임에 넣기 전에 거르는 곳.
//
// 접속에는 로그인이 없어 누구나 어떤 메시지든 보낼 수 있다. 빠졌거나 종류가 다른 값, 맵 밖 좌표가 그대로 들어가면
// 서버가 예외로 죽거나(길찾기가 격자 밖을 읽는다) 다른 사람 화면이 깨진다. 여기서 나온 값은 언제나 쓸 수 있는 값이다.

const config = require("./config");
const mapHelper = require("./map-helper");

function finite(value, fallback) {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

// 지금 맵 안의 왼쪽 위 좌표. 캐릭터(size) 가 맵을 벗어나지 않게 한다.
function position(data, player) {
  const map = mapHelper.getActiveMapSize();
  return {
    x: clamp(finite(data.x, player.x), 0, map.width - player.width),
    y: clamp(finite(data.y, player.y), 0, map.height - player.height),
  };
}

function speed(value) {
  return clamp(finite(value, 0), -config.PLAYER_SPEED_MAX, config.PLAYER_SPEED_MAX);
}

function direction(value, fallback) {
  return finite(value, fallback) % 360;
}

function character(value, fallback) {
  return clamp(Math.floor(finite(value, fallback)), 0, 9999);
}

function weapon(value, fallback) {
  return config.PLAYER_WEAPONS.includes(value) ? value : fallback;
}

// 총구·탄착 좌표. 맵 밖을 겨눌 수 있으므로 맵 안으로 묶지는 않는다. 못 쓰는 값이면 undefined
function point(value) {
  if (!value || typeof value !== "object") {
    return undefined;
  }
  const x = finite(value.x, undefined);
  const y = finite(value.y, undefined);
  if (x === undefined || y === undefined || Math.abs(x) > 1e6 || Math.abs(y) > 1e6) {
    return undefined;
  }
  return { x: x, y: y };
}

// 한 번에 쏜 탄도들(샷건은 펠릿별, 그 외는 1개)
function targetPoints(data) {
  const list = Array.isArray(data.targetPoints) ? data.targetPoints : [data.targetPoint];
  return list.slice(0, config.SHOTGUN_PELLET_COUNT).map(point).filter(Boolean);
}

module.exports = {
  finite,
  position,
  speed,
  direction,
  character,
  weapon,
  point,
  targetPoints,
};
