export type PlayerEventName =
  | 'timeupdate'
  | 'play'
  | 'pause'
  | 'durationchange'
  | 'seeking'
  | 'seeked'

export const PLAYER_EVENT_NAMES: readonly PlayerEventName[] = [
  'timeupdate',
  'play',
  'pause',
  'durationchange',
  'seeking',
  'seeked'
]

export function isPlayerEventName(value: string): value is PlayerEventName {
  return (PLAYER_EVENT_NAMES as readonly string[]).includes(value)
}

/**
 * Main-world helper shared by `playerExec` and the page bridge installer.
 * Every player API call selects the same "main video": prefer a visible video
 * inside the active player container, otherwise the highest scoring visible
 * video excluding `.v-recommend-inline-player` previews.
 */
export const PLAYER_MAIN_PRELUDE = `
function bwVisible(el){if(!el||!el.isConnected)return false;var r=el.getBoundingClientRect();if(r.width<4||r.height<4)return false;var s=getComputedStyle(el);return s.display!=="none"&&s.visibility!=="hidden"&&s.opacity!=="0"}
function bwScore(el){if(!el)return -1;var score=0;if(el.duration>0)score+=2;if(el.readyState>0)score+=2;if(!el.paused&&!el.ended)score+=4;if(bwVisible(el))score+=8;return score}
function bwPick(scope){var list=scope?[].slice.call(scope.querySelectorAll("video")):[];var best=null;var bs=-1;for(var i=0;i<list.length;i++){var x=list[i];var sc=bwScore(x);if(sc>bs){best=x;bs=sc}}return bs>=0?best:null}
function bwVideoId(el){if(!el)return 0;try{var map=window.__biliworkshopVideoIds;if(!map){map=new WeakMap();window.__biliworkshopVideoIds=map}var id=map.get(el);if(!id){var seq=Number(window.__biliworkshopVideoSeq||0)+1;window.__biliworkshopVideoSeq=seq;map.set(el,seq);id=seq}return id}catch(e){return 0}}
function bwSelectMainVideo(p){
  var v=null;
  var scopes=[".app_selected--active .app_selected--shown .bpx-player-container",".app_player--player .bpx-player-container"];
  for(var si=0;si<scopes.length&&!v;si++){var cs=document.querySelectorAll(scopes[si]);for(var ci=0;ci<cs.length;ci++){if(bwVisible(cs[ci])){var cv=bwPick(cs[ci]);if(cv){v=cv;break}}}}
  if(!v){var all=[].slice.call(document.querySelectorAll("video"));var candidates=[];for(var ai=0;ai<all.length;ai++){var av=all[ai];if(av.closest&&av.closest(".v-recommend-inline-player"))continue;if(bwVisible(av))candidates.push(av)}var best=null;var bs=-1;for(var bi=0;bi<candidates.length;bi++){var bv=candidates[bi];var score=bwScore(bv);if(score>bs){best=bv;bs=score}}v=best}
  return v;
}
`.trim()

export function buildPlayerExecCode(body: string): string {
  return `(function(){try{${PLAYER_MAIN_PRELUDE}\nvar p=window.biliPlayer;\nvar v=bwSelectMainVideo(p);\n${body}\n}catch(e){return null}})()`
}

/**
 * Installs one main-world media event listener set per page. Events are
 * queued on `window.__biliworkshopPlayerBridge_v1` and drained by the shared
 * preload sampler, so `seeked`/`seeking` reflect real `<video>` events.
 */
export const PLAYER_BRIDGE_INSTALL_CODE = `(function(){try{
var key="__biliworkshopPlayerBridge_v1";
if(window[key])return true;
${PLAYER_MAIN_PRELUDE}
var bridge={events:[]};
function onMediaEvent(type){return function(e){try{var t=e&&e.target;if(!t||t.tagName!=="VIDEO")return;var p=window.biliPlayer;var main=bwSelectMainVideo(p);if(main&&t!==main)return;if(!main&&t.closest&&t.closest(".v-recommend-inline-player"))return;bridge.events.push({type:type,time:Number(t.currentTime)||0});if(bridge.events.length>50)bridge.events.shift()}catch(_){}}}
["seeking","seeked"].forEach(function(type){document.addEventListener(type,onMediaEvent(type),true)});
window[key]=bridge;
return true;
}catch(e){return false}})()`

export const PLAYER_SNAPSHOT_BODY = `
var bridge=window.__biliworkshopPlayerBridge_v1;
var rawEvents=bridge&&Array.isArray(bridge.events)?bridge.events.splice(0,bridge.events.length):[];
var snapshot={
  hasVideo:!!v,
  videoPid:v?bwVideoId(v):0,
  time:v&&Number.isFinite(Number(v.currentTime))?Number(v.currentTime):0,
  duration:v&&Number.isFinite(Number(v.duration))?Number(v.duration):0,
  paused:v?!!v.paused:false,
  seeking:v?!!v.seeking:false,
  rate:v&&Number(v.playbackRate)>0?Number(v.playbackRate):1,
  muted:v?!!v.muted:false
};
return JSON.stringify({snapshot:snapshot,rawEvents:rawEvents});
`.trim()

export interface PlayerVideoSnapshot {
  hasVideo?: boolean
  videoPid?: number
  time?: number
  duration?: number
  paused?: boolean
  seeking?: boolean
  rate?: number
  muted?: boolean
}

export interface PlayerRawEvent {
  type?: unknown
  time?: unknown
}

export interface PlayerEventEmission {
  event: PlayerEventName
  payload?: unknown
}

export interface PlayerEventState {
  pid: number
  lastTime: number
  lastTimeAt: number
  lastPaused: boolean | null
  lastDuration: number | null
  lastSeeking: boolean | null
}

export function createPlayerEventState(): PlayerEventState {
  return {
    pid: 0,
    lastTime: -Infinity,
    lastTimeAt: -Infinity,
    lastPaused: null,
    lastDuration: null,
    lastSeeking: null
  }
}

export function reducePlayerEvents(
  state: PlayerEventState,
  snapshot: PlayerVideoSnapshot | null | undefined,
  rawEvents: readonly PlayerRawEvent[] | null | undefined,
  now: number
): { state: PlayerEventState; events: PlayerEventEmission[] } {
  const events: PlayerEventEmission[] = []
  if (!snapshot || snapshot.hasVideo !== true) {
    return {
      state: {
        pid: 0,
        lastTime: -Infinity,
        lastTimeAt: -Infinity,
        lastPaused: null,
        lastDuration: null,
        lastSeeking: null
      },
      events
    }
  }

  const pid = typeof snapshot.videoPid === 'number' && Number.isFinite(snapshot.videoPid)
    ? snapshot.videoPid
    : 0
  const time = typeof snapshot.time === 'number' && Number.isFinite(snapshot.time)
    ? snapshot.time
    : NaN
  const duration = typeof snapshot.duration === 'number' && Number.isFinite(snapshot.duration)
    ? snapshot.duration
    : 0
  const paused = snapshot.paused === true
  const seeking = snapshot.seeking === true
  const pidChanged = state.pid !== pid

  let lastPaused = state.lastPaused
  let lastDuration = state.lastDuration
  let lastTime = state.lastTime
  let lastTimeAt = state.lastTimeAt
  let lastSeeking = state.lastSeeking

  if (pidChanged) {
    // New <video> element: establish a fresh baseline without synthesizing
    // play/pause/seek transitions for the newly selected video.
    lastPaused = paused
    lastDuration = duration > 0 ? duration : null
    lastTime = -Infinity
    lastTimeAt = -Infinity
    lastSeeking = seeking
  }

  let sawSeekingRaw = false
  let sawSeekedRaw = false
  const list = Array.isArray(rawEvents) ? rawEvents : []
  for (const raw of list) {
    if (!raw || typeof raw !== 'object') continue
    const type = raw.type
    if (type !== 'seeking' && type !== 'seeked') continue
    const rawTime = typeof raw.time === 'number' && Number.isFinite(raw.time) ? raw.time : NaN
    const payloadTime = Number.isFinite(rawTime) ? rawTime : time
    events.push({
      event: type,
      payload: Number.isFinite(payloadTime) ? payloadTime : undefined
    })
    if (type === 'seeking') {
      lastSeeking = true
      sawSeekingRaw = true
    } else {
      lastSeeking = false
      sawSeekedRaw = true
    }
  }

  if (seeking && lastSeeking !== true && !sawSeekingRaw) {
    events.push({ event: 'seeking', payload: Number.isFinite(time) ? time : undefined })
    lastSeeking = true
  } else if (!seeking && lastSeeking === true && !sawSeekedRaw) {
    events.push({ event: 'seeked', payload: Number.isFinite(time) ? time : undefined })
    lastSeeking = false
  } else if (lastSeeking === null) {
    lastSeeking = seeking
  }

  if (duration > 0) {
    if (lastDuration === null) {
      lastDuration = duration
    } else if (lastDuration !== duration) {
      events.push({ event: 'durationchange', payload: duration })
      lastDuration = duration
    }
  }

  if (lastPaused === null) {
    lastPaused = paused
  } else if (lastPaused !== paused) {
    lastPaused = paused
    events.push({ event: paused ? 'pause' : 'play' })
  }

  if (Number.isFinite(time) && Math.abs(time - lastTime) > 0.05) {
    if (now - lastTimeAt >= 450) {
      events.push({ event: 'timeupdate', payload: time })
      lastTime = time
      lastTimeAt = now
    }
  }

  return {
    state: { pid, lastTime, lastTimeAt, lastPaused, lastDuration, lastSeeking },
    events
  }
}

export interface PlayerEventHubOptions {
  exec<T = unknown>(body: string): Promise<T>
  installBridge(): Promise<boolean>
  log?(message: string): void
  setInterval?(fn: () => void, ms: number): unknown
  clearInterval?(id: unknown): void
  now?(): number
}

export interface PlayerEventHub {
  on(event: string, callback: (payload?: unknown) => void): () => void
  poll(): Promise<void>
  dispose(): void
  listenerCount(): number
}

const PLAYER_SAMPLE_INTERVAL_MS = 250

/**
 * One shared sampler per preload page. Each plugin listener subscribes to the
 * hub instead of starting its own polling interval.
 */
export function createPlayerEventHub(options: PlayerEventHubOptions): PlayerEventHub {
  const setIntervalFn =
    options.setInterval ?? ((fn: () => void, ms: number) => globalThis.setInterval(fn, ms))
  const clearIntervalFn =
    options.clearInterval ?? ((id: unknown) => globalThis.clearInterval(id as ReturnType<typeof setInterval>))
  const now = options.now ?? (() => Date.now())
  const listeners = new Map<PlayerEventName, Set<(payload?: unknown) => void>>()
  let state = createPlayerEventState()
  let timer: unknown = null
  let inFlight = false
  let bridgeReady = false
  let disposed = false

  const totalListeners = (): number => {
    let count = 0
    for (const set of listeners.values()) count += set.size
    return count
  }

  const emit = (event: PlayerEventName, payload?: unknown): void => {
    const set = listeners.get(event)
    if (!set) return
    for (const callback of [...set]) {
      try {
        callback(payload)
      } catch (error) {
        options.log?.(
          `player listener error (${event}): ${
            error instanceof Error ? error.stack || error.message : String(error)
          }`
        )
      }
    }
  }

  const ensureTimer = (): void => {
    if (disposed || timer !== null || totalListeners() === 0) return
    timer = setIntervalFn(() => {
      void hub.poll()
    }, PLAYER_SAMPLE_INTERVAL_MS)
  }

  const stopTimerIfIdle = (): void => {
    if (timer === null || totalListeners() > 0) return
    clearIntervalFn(timer)
    timer = null
  }

  const hub: PlayerEventHub = {
    on(event: string, callback: (payload?: unknown) => void): () => void {
      if (disposed || typeof callback !== 'function' || !isPlayerEventName(event)) {
        return () => {}
      }
      let set = listeners.get(event)
      if (!set) {
        set = new Set()
        listeners.set(event, set)
      }
      set.add(callback)
      ensureTimer()
      let removed = false
      return () => {
        if (removed) return
        removed = true
        const current = listeners.get(event)
        if (!current) return
        current.delete(callback)
        if (current.size === 0) listeners.delete(event)
        stopTimerIfIdle()
      }
    },
    async poll(): Promise<void> {
      if (disposed || inFlight || totalListeners() === 0) return
      inFlight = true
      try {
        if (!bridgeReady) {
          try {
            bridgeReady = (await options.installBridge()) === true
          } catch {
            bridgeReady = false
          }
          if (disposed) return
        }
        const raw = await options.exec<string>(PLAYER_SNAPSHOT_BODY)
        if (disposed || raw === null || raw === undefined) return
        let parsed: unknown
        if (typeof raw === 'string') {
          try {
            parsed = JSON.parse(raw)
          } catch {
            return
          }
        } else {
          parsed = raw
        }
        const data = parsed as { snapshot?: PlayerVideoSnapshot; rawEvents?: PlayerRawEvent[] } | null
        if (!data || typeof data !== 'object') return
        const result = reducePlayerEvents(state, data.snapshot, data.rawEvents, now())
        state = result.state
        for (const item of result.events) emit(item.event, item.payload)
      } catch (error) {
        options.log?.(
          `player sampler error: ${error instanceof Error ? error.message : String(error)}`
        )
      } finally {
        inFlight = false
      }
    },
    dispose(): void {
      if (disposed) return
      disposed = true
      if (timer !== null) {
        clearIntervalFn(timer)
        timer = null
      }
      listeners.clear()
      state = createPlayerEventState()
    },
    listenerCount: totalListeners
  }
  return hub
}
