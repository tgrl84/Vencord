/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./style.css";

import { ChatBarButton } from "@api/ChatButtons";
import { get, set } from "@api/DataStore";
import ErrorBoundary from "@components/ErrorBoundary";
import { Devs } from "@utils/constants";
import { insertTextIntoChatInputBox } from "@utils/discord";
import definePlugin, { IconComponent } from "@utils/types";
import { PopoutProps } from "@vencord/discord-types";
import { Button, Clickable, Forms, Popout, TextInput, useEffect, useRef, useState } from "@webpack/common";

type PinterestPin = {
    imageUrl: string;
    previewUrl: string;
    sourceUrl: string;
    title?: string;
};

type PinterestNative = {
    fetchPinterestPins(query: string): Promise<PinterestPin[]>;
    fetchPinterestPinsPage(query: string, options: { excludeSourceUrls?: string[]; }): Promise<PinterestPin[]>;
};

const Native = VencordNative.pluginHelpers.PinterestSearch as PinterestNative;

const PinterestLogo: IconComponent = ({ height = 20, width = 20, className }) => (
    <svg width="24px" height="24px" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">

        <g id="SVGRepo_bgCarrier" strokeWidth="0" />

        <g id="SVGRepo_tracerCarrier" strokeLinecap="round" strokeLinejoin="round" />

        <g id="SVGRepo_iconCarrier"> <path d="M7.45203 13.1793C6.34409 10.9182 7.8519 6.51197 12.9239 7.23231C18.5104 8.02574 17.505 16.7096 12.8471 16.3704C11.3732 16.2631 10.8159 15.0417 10.6704 13.7938M10.6704 13.7938C10.5601 12.8478 10.6865 11.8866 10.8296 11.3842C11.0738 10.527 11.4786 10.6436 11.1828 11.7774C11.0388 12.3292 10.8632 13.0219 10.6704 13.7938ZM10.6704 13.7938C10.156 15.8537 9.51993 18.4786 9.03959 20.5018M9.03959 20.5018C9.96672 20.8246 10.9629 21 12 21C16.9706 21 21 16.9706 21 12C21 7.02944 16.9706 3 12 3C7.02944 3 3 7.02944 3 12C3 15.9334 5.52335 19.2775 9.03959 20.5018Z" stroke="#c5c6ca" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /> </g>

    </svg>
);

const StarIcon: IconComponent = ({ width = 24, height = 24, className }) => (
    <svg fill="#ffffff" width={width} height={height} viewBox="0 0 24 24" className={className} xmlns="http://www.w3.org/2000/svg">
        <path d="M12 2 L14.92 8.35 L22 9.27 L16.84 14.19 L18.18 21.02 L12 17.77 L5.82 21.02 L7.16 14.19 L2 9.27 L9.08 8.35 L12 2 M12 4.8 L10.33 9.45 L5.34 10.1 L8.91 13.47 L7.94 18.39 L12 15.82 L16.06 18.39 L15.09 13.47 L18.66 10.1 L13.67 9.45 L12 4.8 Z" />
    </svg>
);

const StarIconFilled: IconComponent = ({ width = 24, height = 24, className }) => (
    <svg fill="#ffc107" width={width} height={height} viewBox="0 0 24 24" className={className} xmlns="http://www.w3.org/2000/svg">
        <path d="M12 2 L14.92 8.35 L22 9.27 L16.84 14.19 L18.18 21.02 L12 17.77 L5.82 21.02 L7.16 14.19 L2 9.27 L9.08 8.35 Z" />
    </svg>
);

async function fetchPinterestPins(query: string, signal?: AbortSignal): Promise<PinterestPin[]> {
    const cleanQuery = query.trim();
    if (!cleanQuery) return [];

    console.log("[PinterestSearch] renderer search start", cleanQuery);
    const results = await Native.fetchPinterestPins(cleanQuery);
    if (signal?.aborted) return [];

    console.log("[PinterestSearch] renderer search results", { query: cleanQuery, count: results.length, sample: results.slice(0, 3) });
    return results;
}

async function fetchMorePinterestPins(query: string, excludeSourceUrls: string[], signal?: AbortSignal): Promise<PinterestPin[]> {
    const cleanQuery = query.trim();
    if (!cleanQuery) return [];

    console.log("[PinterestSearch] renderer load more start", { query: cleanQuery, excluded: excludeSourceUrls.length });
    const results = await Native.fetchPinterestPinsPage(cleanQuery, { excludeSourceUrls });
    if (signal?.aborted) return [];

    console.log("[PinterestSearch] renderer load more results", { query: cleanQuery, count: results.length, sample: results.slice(0, 3) });
    return results;
}

function Pin({
    pin,
    isFavorite,
    onFavoriteToggle,
    onSelect
}: {
    pin: PinterestPin;
    isFavorite: boolean;
    onFavoriteToggle: () => void;
    onSelect: () => void;
}) {
    const [isHovered, setHovered] = useState(false);

    return (
        <Clickable
            className="vc-pinterest-card"
            onClick={onSelect}
            onMouseEnter={() => setHovered(true)}
            onMouseLeave={() => setHovered(false)}
            aria-label={`Insert ${pin.title ?? "Pinterest image"}`}
        >
            <img src={pin.previewUrl} alt={pin.title ?? "Pinterest result"} loading="lazy" />
            <div className="vc-pinterest-cardOverlay">
                <span>{pin.title ?? "Click to insert"}</span>
            </div>
            {isHovered && (
                <Clickable
                    className="vc-pinterest-favorite-star"
                    onClick={e => {
                        e.stopPropagation();
                        onFavoriteToggle();
                    }}
                >
                    {isFavorite ? <StarIconFilled /> : <StarIcon />}
                </Clickable>
            )}
        </Clickable>
    );
}

const PinterestSearchPopover = ErrorBoundary.wrap(({ popoutProps }: { popoutProps: PopoutProps; }) => {
    const [query, setQuery] = useState("");
    const [submittedQuery, setSubmittedQuery] = useState("");
    const [pins, setPins] = useState<PinterestPin[]>([]);
    const [loading, setLoading] = useState(false);
    const [loadingMore, setLoadingMore] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const abortRef = useRef<AbortController | null>(null);

    const [favorites, setFavorites] = useState<PinterestPin[]>([]);

    useEffect(() => {
        get<PinterestPin[]>("pinterest-favorites").then(f => f && setFavorites(f));
    }, []);

    const isFavorite = (pin: PinterestPin) => favorites.some(f => f.sourceUrl === pin.sourceUrl);

    const toggleFavorite = (pin: PinterestPin) => {
        const newFavorites = isFavorite(pin)
            ? favorites.filter(f => f.sourceUrl !== pin.sourceUrl)
            : [...favorites, pin];

        setFavorites(newFavorites);
        void set("pinterest-favorites", newFavorites);
    };

    useEffect(() => () => abortRef.current?.abort(), []);

    useEffect(() => {
        if (pins.length === 0) {
            setLoadingMore(false);
        }
    }, [pins.length]);

    async function runSearch(nextQuery = query) {
        const cleanQuery = nextQuery.trim();
        if (!cleanQuery) {
            setPins([]);
            setSubmittedQuery("");
            return;
        }

        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;

        setLoading(true);
        setError(null);
        setSubmittedQuery(cleanQuery);
        setPins([]);
        setLoadingMore(false);

        try {
            const results = await fetchPinterestPins(cleanQuery, controller.signal);
            if (controller.signal.aborted) return;

            setPins(results);
            if (!results.length) {
                console.log("[PinterestSearch] renderer no results", cleanQuery);
                setError(`No usable images found for "${cleanQuery}".`);
            }
        } catch (err) {
            if (controller.signal.aborted) return;

            setPins([]);
            console.error("[PinterestSearch] renderer search error", err);
            setError(err instanceof Error ? err.message : "Pinterest search failed.");
        } finally {
            if (!controller.signal.aborted) {
                setLoading(false);
            }
        }
    }

    async function loadMore() {
        const cleanQuery = submittedQuery.trim();
        if (!cleanQuery || loading || loadingMore) return;
        if (!pins.length) return;

        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;

        setLoadingMore(true);
        setError(null);

        try {
            const morePins = await fetchMorePinterestPins(cleanQuery, pins.map(pin => pin.sourceUrl), controller.signal);
            if (controller.signal.aborted) return;

            if (!morePins.length) {
                console.log("[PinterestSearch] renderer no more results", cleanQuery);
                setError(`No more usable images found for "${cleanQuery}".`);
                return;
            }

            setPins(currentPins => {
                const seen = new Set(currentPins.map(pin => pin.sourceUrl));
                const nextPins = [...currentPins];

                for (const pin of morePins) {
                    if (seen.has(pin.sourceUrl)) continue;
                    seen.add(pin.sourceUrl);
                    nextPins.push(pin);
                }

                return nextPins;
            });
        } catch (err) {
            if (controller.signal.aborted) return;

            console.error("[PinterestSearch] renderer load more error", err);
            setError(err instanceof Error ? err.message : "Failed to load more results.");
        } finally {
            if (!controller.signal.aborted) {
                setLoadingMore(false);
            }
        }
    }

    function insertPinUrl(pin: PinterestPin) {
        insertTextIntoChatInputBox(pin.imageUrl);
        popoutProps.closePopout();
    }

    const hasSearch = submittedQuery.trim().length > 0;
    const itemsToShow = hasSearch ? pins : favorites.slice().reverse();

    return (
        <div className="vc-pinterest-popover">
            <form
                className="vc-pinterest-searchbar"
                onSubmit={event => {
                    event.preventDefault();
                    void runSearch();
                }}
            >
                <div className="vc-pinterest-inputWrap">
                    <TextInput
                        value={query}
                        onChange={setQuery}
                        placeholder="Search Pinterest images"
                        autoFocus={true}
                        onKeyDown={event => {
                            if (event.key === "Enter") {
                                event.preventDefault();
                                void runSearch();
                            }
                        }}
                    />
                </div>
                <Button
                    look={Button.Looks.FILLED}
                    color={Button.Colors.BRAND}
                    onClick={() => void runSearch()}
                    disabled={loading}
                >
                    {loading ? "Searching..." : "Search"}
                </Button>
            </form>

            <div className="vc-pinterest-status">
                {loading && <Forms.FormText>Reading Pinterest results...</Forms.FormText>}
                {!loading && error && <Forms.FormText>{error}</Forms.FormText>}
                {!loading && !error && hasSearch && !pins.length && (
                    <Forms.FormText>No results could be extracted for "{submittedQuery}".</Forms.FormText>
                )}
                {!loading && !hasSearch && !favorites.length && (
                    <Forms.FormText>You have no favorites. Hover over an image and click the star to add one.</Forms.FormText>
                )}
            </div>

            {itemsToShow.length > 0 && (
                <div className="vc-pinterest-grid">
                    {itemsToShow.map(pin => (
                        <Pin
                            key={pin.sourceUrl}
                            pin={pin}
                            isFavorite={isFavorite(pin)}
                            onFavoriteToggle={() => toggleFavorite(pin)}
                            onSelect={() => insertPinUrl(pin)}
                        />
                    ))}
                </div>
            )}

            {hasSearch && pins.length > 0 && (
                <div className="vc-pinterest-actions">
                    <Button
                        look={Button.Looks.FILLED}
                        color={Button.Colors.BRAND}
                        onClick={() => void loadMore()}
                        disabled={loading || loadingMore}
                    >
                        {loadingMore ? "Loading..." : "Load more"}
                    </Button>
                </div>
            )}
        </div>
    );
});

const PinterestChatButton = () => {
    const buttonRef = useRef<HTMLDivElement>(null);
    const [show, setShow] = useState(false);

    return (
        <div ref={buttonRef} className="vc-pinterest-anchor">
            <Popout
                position="top"
                align="right"
                autoInvert
                nudgeAlignIntoViewport
                animation={Popout.Animation.NONE}
                shouldShow={show}
                onRequestClose={() => setShow(false)}
                targetElementRef={buttonRef}
                renderPopout={popoutProps => <PinterestSearchPopover popoutProps={popoutProps} />}
            >
                {(_, { isShown }) => (
                    <ChatBarButton
                        tooltip={isShown ? "Pinterest" : "Pinterest"}
                        onClick={() => setShow(v => !v)}
                    >
                        <PinterestLogo />
                    </ChatBarButton>
                )}
            </Popout>
        </div>
    );
};

export default definePlugin({
    name: "PinterestSearch",
    description: "Search Pinterest images from Discord and insert the selected image URL into the chat input just like Discord's GIF picker.",
    tags: ["Chat", "Media", "Utility"],
    authors: [Devs.tgrl84],

    chatBarButton: {
        icon: PinterestLogo,
        render: PinterestChatButton
    }
});
