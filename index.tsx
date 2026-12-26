/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./style.css";

import { isPluginEnabled } from "@api/PluginManager";
import { Settings, useSettings } from "@api/Settings";
import ErrorBoundary from "@components/ErrorBoundary";
import { Devs } from "@utils/constants";
import { classNameFactory } from "@utils/css";
import definePlugin from "@utils/types";
import type { Channel } from "@vencord/discord-types";
import { GuildStore, PermissionsBits, PermissionStore, RTCConnectionStore, Tooltip, useStateFromStores, VoiceStateStore } from "@webpack/common";

import { PATTERNS } from "./patterns";
import { badgeDef, SETTING_KEYS, settings } from "./settings";
import { getRegionAbbreviation, getVoiceServerCode, isVoiceChannel } from "./utils/channels";

const cl = classNameFactory("vc-channelBadgesFork-");
const { badgeIds } = PATTERNS;

type Store = ReturnType<typeof settings.use>;
type Status = "good" | "average" | "bad";

interface BadgeEntry {
    id: number;
    title?: string;
    label?: string;
    status?: Status;
}

function getConnectionStatus(): Status {
    const state = RTCConnectionStore.getState();
    if (state === PATTERNS.rtc.connected) return PATTERNS.rtc.quality[RTCConnectionStore.getQuality()];
    return (PATTERNS.rtc.bad as readonly string[]).includes(state) ? "bad" : "average";
}

let honeypotList = "";
let honeypotIds = new Set<string>();

function isHoneypot(channelId: string) {
    const list = String(Settings.plugins[PATTERNS.honeypotPlugin].honeypotChannels ?? "");
    if (list !== honeypotList) {
        honeypotList = list;
        honeypotIds = new Set(list.split(",").map(id => id.trim()));
    }
    return honeypotIds.has(channelId);
}

function Badge({ entry: { id, title, label, status }, s }: { entry: BadgeEntry; s: Store; }) {
    const def = badgeDef(id);
    const color = String(s[def.color]);
    return (
        <Tooltip text={title ?? def.title}>
            {props => (
                <div
                    {...props}
                    className={cl("badge", def.css, { [`status-${status}`]: status != null })}
                    style={color && !status ? { backgroundColor: color } : undefined}
                >
                    {label ?? (def.label ? String(s[def.label]) : "")}
                </div>
            )}
        </Tooltip>
    );
}

const ChannelBadges = ErrorBoundary.wrap(({ channel }: { channel: Channel; }) => {
    const s = settings.use(SETTING_KEYS);
    useSettings([PATTERNS.honeypotSetting]);

    const isVoice = isVoiceChannel(channel);
    const wantsFull = isVoice && s.showFullBadge && channel.userLimit > 0;
    const wantsLockedVoice = isVoice && s.showLockedVoiceBadge;
    const wantsRegion = isVoice && s.showRegionBadge;

    const isFull = useStateFromStores([VoiceStateStore], () =>
        wantsFull && Object.keys(VoiceStateStore.getVoiceStatesForChannel(channel.id)).length >= channel.userLimit, [channel, wantsFull]);
    const isLockedVoice = useStateFromStores([PermissionStore], () => wantsLockedVoice && !PermissionStore.can(PermissionsBits.CONNECT, channel), [channel, wantsLockedVoice]);
    const hostname = useStateFromStores([RTCConnectionStore], () =>
        wantsRegion && RTCConnectionStore.getChannelId() === channel.id ? RTCConnectionStore.getHostname() : null, [channel.id, wantsRegion]);
    const quality = useStateFromStores([RTCConnectionStore], () =>
        wantsRegion && RTCConnectionStore.getChannelId() === channel.id ? getConnectionStatus() : undefined, [channel.id, wantsRegion]);
    const isRules = useStateFromStores([GuildStore], () => GuildStore.getGuild(channel.guild_id)?.rulesChannelId === channel.id, [channel.guild_id, channel.id]);

    const entries: BadgeEntry[] = [];
    const add = (condition: boolean, entry: BadgeEntry) => {
        if (condition && s[badgeDef(entry.id).show]) entries.push(entry);
    };

    add(s.showHoneypotBadge && isPluginEnabled(PATTERNS.honeypotPlugin) && isHoneypot(channel.id), { id: badgeIds.honeypot });
    add(isFull, { id: badgeIds.full });
    add(isLockedVoice, { id: badgeIds.lockedVoice });
    add(channel.isLockedThread() || channel.isArchivedThread(), { id: badgeIds.locked });
    add(channel.isNSFW(), { id: badgeIds.nsfw });
    add(isRules, { id: badgeIds.rules });

    if (wantsRegion) {
        const region = channel.rtcRegion;
        const server = s.showUsedServer && hostname ? getVoiceServerCode(hostname) : null;
        const status = s.colorRegionByQuality ? quality : undefined;
        const regionTitle = region ? `Voice region: ${region}` : "Voice region: automatic";
        add(!!region || s.showRegionAutoBadge || !!server, server
            ? { id: badgeIds.region, title: `Voice server in use: ${hostname}\n${regionTitle}`, label: server, status }
            : { id: badgeIds.region, title: regionTitle, label: region ? getRegionAbbreviation(region) : s.regionAutoBadgeLabel, status });
    }

    if (s.oneBadgePerChannel) entries.splice(1);
    if (!entries.length || !s.oneBadgePerChannel) add(true, { id: channel.type });

    if (!entries.length) return null;
    return <div className={cl("container")}>{entries.map(entry => <Badge key={entry.id} entry={entry} s={s} />)}</div>;
}, { noop: true });

export default definePlugin({
    name: "ChannelBadges (Fork)",
    description: "Adds customizable badges to channels in the channel list.",
    tags: ["Appearance", "Customisation", "Servers"],
    authors: [
        Devs.creations,
        Devs.thororen,
        { name: "Antigravity.AI", id: 0n }
    ],
    settings,
    patches: [
        {
            find: PATTERNS.patches.channelFind,
            replacement: {
                match: PATTERNS.patches.channelMatch,
                replace: "$&,$self.renderChannelBadges($1)"
            }
        },
        {
            find: PATTERNS.patches.threadFind,
            replacement: {
                match: PATTERNS.patches.threadMatch,
                replace: "$&,$self.renderChannelBadges($1)"
            }
        }
    ],

    renderChannelBadges(channel: Channel) {
        return <ChannelBadges channel={channel} />;
    }
});
