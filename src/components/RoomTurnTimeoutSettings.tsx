import {
  MAX_ROOM_TURN_TIMEOUT_MINUTES,
  MIN_ROOM_TURN_TIMEOUT_MINUTES,
  parseRoomTurnTimeoutMinutes,
} from "@/lib/room-turn-timeout";
import { t } from "@/lib/i18n";
import { MinutesSetting } from "./MinutesSetting";

export function RoomTurnTimeoutSettings() {
  return (
    <MinutesSetting
      id="room-turn-timeout"
      min={MIN_ROOM_TURN_TIMEOUT_MINUTES}
      max={MAX_ROOM_TURN_TIMEOUT_MINUTES}
      parse={parseRoomTurnTimeoutMinutes}
      change={(minutes) => ({ rooms: { turnTimeoutMinutes: minutes } })}
      read={(config) => config?.rooms.turnTimeoutMinutes ?? 5}
      words={{
        label: t("settings.roomTurns.label"),
        minutes: t("settings.roomTurns.minutes"),
        help: t("settings.roomTurns.help"),
        range: t("settings.roomTurns.range"),
        error: t("settings.roomTurns.error"),
      }}
    />
  );
}
