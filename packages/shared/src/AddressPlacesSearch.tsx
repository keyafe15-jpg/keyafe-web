import { useEffect, useEffectEvent, useRef, useState, type CSSProperties } from "react";
import {
  getGoogleMapsApiKey,
  kolkataLocationBias,
  loadPlacesLibrary,
  parsePlace,
  type ParsedPlace,
} from "./places";
import { cx } from "./cx";

export type PlacesSearchStatus = "loading" | "ready" | "fallback" | "error" | "manual";

export function placesNeedsManual(status: PlacesSearchStatus): boolean {
  return status === "error" || status === "fallback" || status === "manual";
}

export type AddressPlacesSearchProps = {
  value: string;
  onChange: (value: string) => void;
  onPlaceSelect: (place: ParsedPlace) => void;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
  fallbackInputClassName?: string;
  hintClassName?: string;
  errorHintClassName?: string;
  onStatusChange?: (status: PlacesSearchStatus) => void;
  onNeedManual?: () => void;
};

/**
 * Google Places autocomplete for Uber/Rapido map search.
 * Populates parent fields via `onPlaceSelect`; the search string stays editable.
 */
export function AddressPlacesSearch({
  value,
  onChange,
  onPlaceSelect,
  placeholder = "Start typing your building, society, or area",
  className,
  disabled,
  fallbackInputClassName: _fallbackInputClassName,
  hintClassName = "mt-1 text-[11px] text-slate-500",
  errorHintClassName = "mt-1 text-[11px] text-brand-700",
  onStatusChange,
  onNeedManual,
}: AddressPlacesSearchProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const elementRef = useRef<google.maps.places.PlaceAutocompleteElement | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "fallback" | "error">(() =>
    getGoogleMapsApiKey() ? "loading" : "fallback",
  );
  const [choseManual, setChoseManual] = useState(false);

  const placesDown = status === "fallback" || status === "error";
  const effectiveStatus: PlacesSearchStatus = choseManual ? "manual" : status;

  const handleSelect = useEffectEvent(
    async (event: google.maps.places.PlacePredictionSelectEvent) => {
      const prediction = event.placePrediction;
      if (!prediction) return;

      try {
        const place = prediction.toPlace();
        await place.fetchFields({
          fields: ["displayName", "formattedAddress", "addressComponents"],
        });
        const parsed = parsePlace(place);
        onChange(parsed.mapSearchQuery);
        onPlaceSelect(parsed);
        if (elementRef.current) {
          elementRef.current.value = parsed.mapSearchQuery;
        }
      } catch {
        const typed = elementRef.current?.value ?? "";
        if (typed) onChange(typed);
        setStatus("error");
      }
    },
  );

  const handleInput = useEffectEvent(() => {
    const next = elementRef.current?.value ?? "";
    onChange(next);
  });

  const handleError = useEffectEvent(() => {
    const typed = elementRef.current?.value ?? "";
    if (typed) onChange(typed);
    setStatus("error");
  });

  const notifyStatus = useEffectEvent((next: PlacesSearchStatus) => {
    onStatusChange?.(next);
  });

  useEffect(() => {
    notifyStatus(effectiveStatus);
  }, [effectiveStatus, notifyStatus]);

  useEffect(() => {
    if (!getGoogleMapsApiKey()) {
      setStatus("fallback");
      return;
    }

    let cancelled = false;
    let element: google.maps.places.PlaceAutocompleteElement | null = null;
    let onSelect: ((e: Event) => void) | null = null;
    let onInput: ((e: Event) => void) | null = null;
    let onGmpError: ((e: Event) => void) | null = null;

    void loadPlacesLibrary()
      .then((places) => {
        if (cancelled || !hostRef.current) return;

        element = new places.PlaceAutocompleteElement({
          includedRegionCodes: ["in"],
          locationBias: kolkataLocationBias(),
          placeholder,
        });
        element.style.width = "100%";
        element.style.maxWidth = "100%";
        element.style.minWidth = "0";
        (element.style as CSSProperties & { colorScheme?: string }).colorScheme = "light";
        if (disabled) element.disabled = true;
        if (value) element.value = value;

        onSelect = (e) => {
          void handleSelect(e as google.maps.places.PlacePredictionSelectEvent);
        };
        onInput = () => handleInput();
        onGmpError = () => handleError();

        element.addEventListener("gmp-select", onSelect);
        element.addEventListener("input", onInput);
        element.addEventListener("gmp-error", onGmpError);

        hostRef.current.replaceChildren(element);
        elementRef.current = element;
        setStatus("ready");
      })
      .catch(() => {
        if (!cancelled) setStatus("error");
      });

    return () => {
      cancelled = true;
      if (element) {
        if (onSelect) element.removeEventListener("gmp-select", onSelect);
        if (onInput) element.removeEventListener("input", onInput);
        if (onGmpError) element.removeEventListener("gmp-error", onGmpError);
        element.remove();
      }
      elementRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const el = elementRef.current;
    if (!el || status !== "ready" || placesDown) return;
    if (el.value !== value) el.value = value;
  }, [value, status, placesDown]);

  useEffect(() => {
    const el = elementRef.current;
    if (!el || status !== "ready" || placesDown) return;
    el.placeholder = placeholder;
  }, [placeholder, status, placesDown]);

  useEffect(() => {
    const el = elementRef.current;
    if (!el || status !== "ready" || placesDown) return;
    el.disabled = Boolean(disabled);
  }, [disabled, status, placesDown]);

  const enterManually = () => {
    setChoseManual(true);
    onNeedManual?.();
  };

  return (
    <div className={cx("relative max-w-full min-w-0", className)}>
      {status === "loading" && !placesDown && (
        <p className={hintClassName}>Loading search…</p>
      )}

      <div
        ref={hostRef}
        className={cx("w-full", placesDown && "hidden")}
        aria-hidden={placesDown}
      />

      {status === "error" && (
        <p className={errorHintClassName}>Search is down. Enter the address below.</p>
      )}
      {status === "fallback" && (
        <p className={hintClassName}>Enter the address below.</p>
      )}
      {status === "ready" && (
        <div className={hintClassName}>
          <p>Search a landmark for the rider.</p>
          {!choseManual && (
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                enterManually();
              }}
              className="mt-0.5 font-medium text-inherit underline decoration-current/40 hover:decoration-current"
            >
              Enter address manually
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export type { ParsedPlace };
