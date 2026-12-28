import { useEffect, useState, type ReactNode } from "react";
import { AddressPlacesSearch, placesNeedsManual } from "./AddressPlacesSearch";
import { useAddressSearchFlow } from "./useAddressSearchFlow";
import { cx } from "./cx";
import type { ParsedPlace } from "./places";

export function addressSummary(
  line1: string,
  line2: string,
  landmark: string,
  pincode: string,
): string {
  const bits = [line2.trim(), landmark.trim(), pincode.trim()].filter(Boolean);
  const head = line1.trim() || "Address";
  return bits.length ? `${head} · ${bits.join(" · ")}` : head;
}

export type CompactAddressFieldsProps = {
  searchLabel?: string;
  searchPlaceholder?: string;
  searchValue: string;
  onSearchChange: (value: string) => void;
  onPlaceSelect: (place: ParsedPlace) => void;
  line1: string;
  line2: string;
  landmark: string;
  pincode: string;
  onLine1: (value: string) => void;
  onLine2: (value: string) => void;
  onLandmark: (value: string) => void;
  onPincode: (value: string) => void;
  line1Error?: string;
  pincodeError?: string;
  searchError?: string;
  forceOpen?: boolean;
  besidePincode?: ReactNode;
  className?: string;
  inputClassName?: string;
  errorInputClassName?: string;
  labelClassName?: string;
  errorLabelClassName?: string;
  errorTextClassName?: string;
  requiredMarkClassName?: string;
  summaryClassName?: string;
  editClassName?: string;
  addLinkClassName?: string;
  doneClassName?: string;
  hintClassName?: string;
  errorHintClassName?: string;
  line1Placeholder?: string;
  line2Placeholder?: string;
  landmarkPlaceholder?: string;
  pincodePlaceholder?: string;
  line1Label?: string;
  line2Label?: string;
  landmarkLabel?: string;
  pincodeLabel?: string;
  addFlatLabel?: string;
  addLandmarkLabel?: string;
};

export function CompactAddressFields({
  searchLabel = "Search address",
  searchPlaceholder = "Building, society, or area",
  searchValue,
  onSearchChange,
  onPlaceSelect,
  line1,
  line2,
  landmark,
  pincode,
  onLine1,
  onLine2,
  onLandmark,
  onPincode,
  line1Error,
  pincodeError,
  searchError,
  forceOpen,
  besidePincode,
  className,
  inputClassName,
  errorInputClassName,
  labelClassName,
  errorLabelClassName,
  errorTextClassName,
  requiredMarkClassName,
  summaryClassName,
  editClassName,
  addLinkClassName,
  doneClassName,
  hintClassName,
  errorHintClassName,
  line1Placeholder = "12A, Prince Anwar Shah Road",
  line2Placeholder = "3B",
  landmarkPlaceholder = "Near South City",
  pincodePlaceholder = "700001",
  line1Label = "Line 1",
  line2Label = "Flat / floor",
  landmarkLabel = "Landmark",
  pincodeLabel = "PIN",
  addFlatLabel = "Add flat",
  addLandmarkLabel = "Add landmark",
}: CompactAddressFieldsProps) {
  const flow = useAddressSearchFlow();
  const { openDetails, closeDetails, onNeedManual, onPlacePicked, onStatusChange } = flow;
  const hasAddress = line1.trim().length > 0 || pincode.trim().length > 0;
  const lockedOpen = Boolean(forceOpen || line1Error || pincodeError);
  const [landmarkOpen, setLandmarkOpen] = useState(() => landmark.trim().length > 0);
  const [flatOpen, setFlatOpen] = useState(() => line2.trim().length > 0);

  useEffect(() => {
    if (lockedOpen) openDetails();
  }, [lockedOpen, openDetails]);

  useEffect(() => {
    if (landmark.trim()) setLandmarkOpen(true);
  }, [landmark]);

  useEffect(() => {
    if (line2.trim()) setFlatOpen(true);
  }, [line2]);

  const fieldsOpen =
    flow.showManual || lockedOpen || (placesNeedsManual(flow.status) && !hasAddress);

  const onPlace = (place: ParsedPlace) => {
    onPlacePicked();
    onPlaceSelect(place);
  };

  return (
    <div className={className}>
      <label className="block">
        <MiniLabel
          required={flow.searchRequired}
          error={searchError}
          labelClassName={labelClassName}
          errorLabelClassName={errorLabelClassName}
          requiredMarkClassName={requiredMarkClassName}
        >
          {searchLabel}
        </MiniLabel>
        <AddressPlacesSearch
          value={searchValue}
          onChange={onSearchChange}
          onStatusChange={onStatusChange}
          onNeedManual={onNeedManual}
          onPlaceSelect={onPlace}
          placeholder={searchPlaceholder}
          hintClassName={hintClassName}
          errorHintClassName={errorHintClassName}
        />
        {searchError && <p className={errorTextClassName}>{searchError}</p>}
      </label>

      {fieldsOpen ? (
        <div className="mt-2 space-y-2">
          <label className="block">
            <MiniLabel
              required
              error={line1Error}
              labelClassName={labelClassName}
              errorLabelClassName={errorLabelClassName}
              requiredMarkClassName={requiredMarkClassName}
            >
              {line1Label}
            </MiniLabel>
            <input
              value={line1}
              onChange={(e) => onLine1(e.target.value)}
              placeholder={line1Placeholder}
              className={cx(inputClassName, line1Error && errorInputClassName)}
            />
            {line1Error && <p className={errorTextClassName}>{line1Error}</p>}
          </label>
          {flatOpen && (
            <label className="block">
              <MiniLabel labelClassName={labelClassName}>{line2Label}</MiniLabel>
              <input
                value={line2}
                onChange={(e) => onLine2(e.target.value)}
                placeholder={line2Placeholder}
                className={inputClassName}
              />
            </label>
          )}
          <div
            className={cx(
              "grid gap-2",
              besidePincode ? "grid-cols-[6.5rem_minmax(0,1fr)]" : "grid-cols-1 sm:max-w-[6.5rem]",
            )}
          >
            <label>
              <MiniLabel
                required
                error={pincodeError}
                labelClassName={labelClassName}
                errorLabelClassName={errorLabelClassName}
                requiredMarkClassName={requiredMarkClassName}
              >
                {pincodeLabel}
              </MiniLabel>
              <input
                inputMode="numeric"
                maxLength={6}
                value={pincode}
                onChange={(e) => onPincode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                placeholder={pincodePlaceholder}
                className={cx(inputClassName, "tabular-nums", pincodeError && errorInputClassName)}
              />
            </label>
            {besidePincode}
          </div>
          {pincodeError && <p className={errorTextClassName}>{pincodeError}</p>}
          {landmarkOpen && (
            <label className="block">
              <MiniLabel labelClassName={labelClassName}>{landmarkLabel}</MiniLabel>
              <input
                value={landmark}
                onChange={(e) => onLandmark(e.target.value)}
                placeholder={landmarkPlaceholder}
                className={inputClassName}
              />
            </label>
          )}
          {(!flatOpen || !landmarkOpen || (hasAddress && !lockedOpen)) && (
            <div className="flex items-center justify-between gap-3">
              <span className="flex min-w-0 flex-wrap gap-x-3">
                {!flatOpen && (
                  <button
                    type="button"
                    onClick={() => setFlatOpen(true)}
                    className={addLinkClassName}
                  >
                    {addFlatLabel}
                  </button>
                )}
                {!landmarkOpen && (
                  <button
                    type="button"
                    onClick={() => setLandmarkOpen(true)}
                    className={addLinkClassName}
                  >
                    {addLandmarkLabel}
                  </button>
                )}
              </span>
              {hasAddress && !lockedOpen && (
                <button type="button" onClick={closeDetails} className={doneClassName}>
                  Done
                </button>
              )}
            </div>
          )}
        </div>
      ) : hasAddress ? (
        <>
          <button type="button" onClick={openDetails} className={summaryClassName}>
            <span className="min-w-0">{addressSummary(line1, line2, landmark, pincode)}</span>
            <span className={editClassName}>Edit</span>
          </button>
          {besidePincode && <div className="mt-2 sm:max-w-[11rem]">{besidePincode}</div>}
        </>
      ) : null}
    </div>
  );
}

function MiniLabel({
  children,
  required,
  error,
  labelClassName,
  errorLabelClassName,
  requiredMarkClassName,
}: {
  children: ReactNode;
  required?: boolean;
  error?: string;
  labelClassName?: string;
  errorLabelClassName?: string;
  requiredMarkClassName?: string;
}) {
  return (
    <span className={cx("mb-0.5 block", labelClassName, error && errorLabelClassName)}>
      {children}
      {required && (
        <span aria-hidden="true" className={requiredMarkClassName}>
          *
        </span>
      )}
    </span>
  );
}
