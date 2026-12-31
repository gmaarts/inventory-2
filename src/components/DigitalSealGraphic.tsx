import { useId } from 'react';
import type { StoreSettings } from '../types';
import {
  type DigitalSealBorderStyle,
  type DigitalSealFont,
  type DigitalSealSettings,
  parseDigitalSealSettings,
  resolveSealDateText,
} from '../lib/seal';

export interface DigitalSealGraphicProps {
  settings: Pick<
    StoreSettings,
    | 'storeName'
    | 'tagline'
    | 'branchLocation'
    | 'streetAddress'
    | 'storePhone'
    | 'storeEmail'
    | 'taxId'
    | 'registrationNo'
    | 'vatNumber'
    | 'logoUrl'
    | 'stampLabel'
    | 'stampSettingsJson'
  >;
  sealOverride?: DigitalSealSettings;
  docDate?: string | null;
  docRef?: string | null;
  thermal?: boolean;
  className?: string;
}

function getFontFamilyCss(font: DigitalSealFont): string {
  if (font === 'serif') return 'Georgia, "Times New Roman", Times, serif';
  if (font === 'mono') return '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace';
  return '"Plus Jakarta Sans", "DM Sans", system-ui, -apple-system, sans-serif';
}

function getBorderStroke(borderStyle: DigitalSealBorderStyle): {
  outerWidth: number;
  dasharray?: string;
  hasInner: boolean;
  innerWidth: number;
} {
  switch (borderStyle) {
    case 'double':
      return { outerWidth: 2.6, hasInner: true, innerWidth: 1.1 };
    case 'bold':
      return { outerWidth: 4.5, hasInner: false, innerWidth: 0 };
    case 'dashed':
      return { outerWidth: 2.2, dasharray: '7 4', hasInner: true, innerWidth: 0.9 };
    default:
      return { outerWidth: 2.4, hasInner: false, innerWidth: 0 };
  }
}

function truncateText(text: string, max: number): string {
  const clean = text.trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, Math.max(1, max - 1))}…`;
}

function fitFontSize(text: string, base: number, maxLen: number, min: number): number {
  const len = text.trim().length;
  if (len <= maxLen) return base;
  return Math.max(min, Number((base * (maxLen / len)).toFixed(1)));
}

export function DigitalSealGraphic({
  settings,
  sealOverride,
  docDate,
  docRef,
  thermal = false,
  className = '',
}: DigitalSealGraphicProps) {
  const rawId = useId();
  const uid = rawId.replace(/[^a-zA-Z0-9_-]/g, '');

  const seal = sealOverride ?? parseDigitalSealSettings(settings.stampSettingsJson);
  const ink = thermal && seal.thermalMonochrome ? '#0f172a' : seal.inkColor;
  const opacity = thermal && seal.thermalMonochrome ? Math.max(0.95, seal.inkOpacity) : seal.inkOpacity;
  const useDistress = seal.distressEffect && !thermal;
  const fontFamily = getFontFamilyCss(seal.fontFamily);
  const border = getBorderStroke(seal.borderStyle);

  const headerText = (seal.headerText || settings.storeName || 'STORE NAME').toUpperCase();
  const subHeader = seal.subHeaderText.trim();
  const centerLabel = (seal.centerText || settings.stampLabel || 'OFFICIAL STAMP').toUpperCase();
  const dateText = seal.showDate ? resolveSealDateText(seal.dateMode, docDate) : '';
  const hasLogo = seal.showLogo && Boolean(settings.logoUrl);

  const detailLines: string[] = [];
  if (seal.showBranch && settings.branchLocation) detailLines.push(settings.branchLocation);
  if (seal.showStreetAddress && settings.streetAddress) detailLines.push(settings.streetAddress);
  if (seal.showPhone && settings.storePhone) detailLines.push(`Tel: ${settings.storePhone}`);
  if (seal.showEmail && settings.storeEmail) detailLines.push(settings.storeEmail);
  if (seal.showTaxId && settings.taxId) {
    detailLines.push(`${seal.taxIdLabel || 'PIN:'} ${settings.taxId}`);
  }
  if (seal.showRegNo && settings.registrationNo) {
    detailLines.push(`REG: ${settings.registrationNo}`);
  }
  if (seal.showVatNo && settings.vatNumber) {
    detailLines.push(`VAT: ${settings.vatNumber}`);
  }
  if (seal.showDocRef && docRef) {
    detailLines.push(`REF: ${docRef}`);
  }

  const baseWidthPx = thermal ? 168 : 196;
  const transformValue = `rotate(${seal.rotationDeg}deg) scale(${seal.scale})`;

  // 1. Custom uploaded rubber stamp image mode
  if (seal.useCustomImage && seal.customImageUrl) {
    return (
      <div
        className={`inline-flex items-center justify-center select-none ${className}`}
        data-digital-seal="custom-image"
      >
        <img
          src={seal.customImageUrl}
          alt={centerLabel}
          style={{
            maxWidth: `${Math.round(baseWidthPx * 0.96)}px`,
            maxHeight: thermal ? '82px' : '112px',
            opacity,
            transform: transformValue,
            filter: thermal && seal.thermalMonochrome ? 'grayscale(1) contrast(1.5)' : undefined,
            printColorAdjust: 'exact',
            WebkitPrintColorAdjust: 'exact',
          }}
          className="object-contain pointer-events-none"
        />
      </div>
    );
  }

  const filterId = `seal-ink-${uid}`;
  const topPathId = `seal-top-${uid}`;
  const botPathId = `seal-bot-${uid}`;
  const clipLogoId = `seal-logo-${uid}`;

  const distressFilterDef = useDistress ? (
    <filter id={filterId} x="-5%" y="-5%" width="110%" height="110%">
      <feTurbulence
        type="fractalNoise"
        baseFrequency="0.65"
        numOctaves="2"
        seed="7"
        result="noise"
      />
      <feColorMatrix
        type="matrix"
        values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 3.2 -0.9"
        in="noise"
        result="alphaMask"
      />
      <feComposite in="SourceGraphic" in2="alphaMask" operator="in" />
    </filter>
  ) : null;

  // 2. Circular corporate seal
  if (seal.shape === 'circle') {
    const size = thermal ? 124 : 148;
    const footerCurve = (
      seal.customFooter ||
      (seal.showBranch && settings.branchLocation) ||
      settings.branchLocation ||
      'OFFICIAL SEAL'
    ).toUpperCase();

    const innerCompactLines: string[] = [];
    if (seal.showTaxId && settings.taxId) {
      innerCompactLines.push(`${seal.taxIdLabel || 'PIN:'} ${settings.taxId}`);
    }
    if (seal.showRegNo && settings.registrationNo) {
      innerCompactLines.push(`REG: ${settings.registrationNo}`);
    }
    if (seal.showPhone && settings.storePhone) {
      innerCompactLines.push(settings.storePhone);
    }
    if (seal.showDocRef && docRef) {
      innerCompactLines.push(truncateText(docRef, 14));
    }

    return (
      <div
        className={`inline-flex items-center justify-center select-none ${className}`}
        data-digital-seal="circle"
      >
        <svg
          width={size}
          height={size}
          viewBox="0 0 180 180"
          role="img"
          aria-label={centerLabel}
          style={{
            transform: transformValue,
            opacity,
            printColorAdjust: 'exact',
            WebkitPrintColorAdjust: 'exact',
          }}
          className="overflow-visible"
        >
          <defs>
            {distressFilterDef}
            <path id={topPathId} d="M 24,90 A 66,66 0 1,1 156,90" fill="none" />
            <path id={botPathId} d="M 156,90 A 66,66 0 1,1 24,90" fill="none" />
            {hasLogo && (
              <clipPath id={clipLogoId}>
                <circle cx="90" cy="60" r="11" />
              </clipPath>
            )}
          </defs>
          <g filter={useDistress ? `url(#${filterId})` : undefined}>
            <circle
              cx="90"
              cy="90"
              r="84"
              fill="none"
              stroke={ink}
              strokeWidth={border.outerWidth}
              strokeDasharray={border.dasharray}
            />
            {border.hasInner && (
              <circle
                cx="90"
                cy="90"
                r="77"
                fill="none"
                stroke={ink}
                strokeWidth={border.innerWidth}
              />
            )}
            <circle cx="90" cy="90" r="53" fill="none" stroke={ink} strokeWidth={1.1} />

            {/* Curved top header */}
            <text
              fill={ink}
              fontFamily={fontFamily}
              fontSize={fitFontSize(headerText, 11.2, 22, 7.6)}
              fontWeight="800"
              letterSpacing="1.1"
            >
              <textPath href={`#${topPathId}`} startOffset="50%" textAnchor="middle">
                {truncateText(headerText, 30)}
              </textPath>
            </text>

            {/* Curved bottom text */}
            <text
              fill={ink}
              fontFamily={fontFamily}
              fontSize={fitFontSize(footerCurve, 9.8, 22, 7.2)}
              fontWeight="700"
              letterSpacing="1.3"
            >
              <textPath href={`#${botPathId}`} startOffset="50%" textAnchor="middle">
                {truncateText(footerCurve, 28)}
              </textPath>
            </text>

            {seal.showStars && (
              <>
                <text x="24" y="94" fill={ink} fontSize="11" textAnchor="middle">
                  ★
                </text>
                <text x="156" y="94" fill={ink} fontSize="11" textAnchor="middle">
                  ★
                </text>
              </>
            )}

            {/* Inner center content */}
            {hasLogo && (
              <image
                href={settings.logoUrl}
                x="79"
                y="49"
                width="22"
                height="22"
                preserveAspectRatio="xMidYMid slice"
                clipPath={`url(#${clipLogoId})`}
                opacity={0.9}
              />
            )}
            <line x1="44" y1={hasLogo ? 74 : 71} x2="136" y2={hasLogo ? 74 : 71} stroke={ink} strokeWidth="0.9" />
            <text
              x="90"
              y={hasLogo ? 89 : 88}
              fill={ink}
              fontFamily={fontFamily}
              fontSize={fitFontSize(centerLabel, 11.2, 13, 7.5)}
              fontWeight="900"
              letterSpacing="0.8"
              textAnchor="middle"
            >
              {truncateText(centerLabel, 20)}
            </text>
            {dateText && (
              <text
                x="90"
                y={hasLogo ? 102 : 103}
                fill={ink}
                fontFamily='"JetBrains Mono", ui-monospace, monospace'
                fontSize={seal.dateMode === 'blank' ? 7.2 : 8.5}
                fontWeight="700"
                textAnchor="middle"
              >
                {dateText}
              </text>
            )}
            <line
              x1="44"
              y1={hasLogo ? 107 : 109}
              x2="136"
              y2={hasLogo ? 107 : 109}
              stroke={ink}
              strokeWidth="0.9"
            />
            {innerCompactLines.slice(0, 2).map((line, i) => (
              <text
                key={i}
                x="90"
                y={(hasLogo ? 119 : 121) + i * 9}
                fill={ink}
                fontFamily='"JetBrains Mono", ui-monospace, monospace'
                fontSize={fitFontSize(line, 6.8, 18, 5.4)}
                fontWeight="700"
                textAnchor="middle"
              >
                {truncateText(line, 22)}
              </text>
            ))}
          </g>
        </svg>
      </div>
    );
  }

  // 3. Traditional oval corporate stamp
  if (seal.shape === 'oval') {
    const w = thermal ? 166 : 196;
    const h = Math.round(w * 0.56);
    const footerCurve = (
      seal.customFooter ||
      (seal.showBranch && settings.branchLocation) ||
      settings.branchLocation ||
      'VERIFIED'
    ).toUpperCase();

    return (
      <div
        className={`inline-flex items-center justify-center select-none ${className}`}
        data-digital-seal="oval"
      >
        <svg
          width={w}
          height={h}
          viewBox="0 0 240 134"
          role="img"
          aria-label={centerLabel}
          style={{
            transform: transformValue,
            opacity,
            printColorAdjust: 'exact',
            WebkitPrintColorAdjust: 'exact',
          }}
          className="overflow-visible"
        >
          <defs>
            {distressFilterDef}
            <path id={topPathId} d="M 28,67 A 92,43 0 0,1 212,67" fill="none" />
            <path id={botPathId} d="M 212,67 A 92,43 0 0,1 28,67" fill="none" />
          </defs>
          <g filter={useDistress ? `url(#${filterId})` : undefined}>
            <ellipse
              cx="120"
              cy="67"
              rx="114"
              ry="60"
              fill="none"
              stroke={ink}
              strokeWidth={border.outerWidth}
              strokeDasharray={border.dasharray}
            />
            {border.hasInner && (
              <ellipse
                cx="120"
                cy="67"
                rx="107"
                ry="53"
                fill="none"
                stroke={ink}
                strokeWidth={border.innerWidth}
              />
            )}
            <ellipse cx="120" cy="67" rx="80" ry="30" fill="none" stroke={ink} strokeWidth={0.9} />

            <text
              fill={ink}
              fontFamily={fontFamily}
              fontSize={fitFontSize(headerText, 10.6, 26, 7.2)}
              fontWeight="800"
              letterSpacing="1"
            >
              <textPath href={`#${topPathId}`} startOffset="50%" textAnchor="middle">
                {truncateText(headerText, 34)}
              </textPath>
            </text>
            <text
              fill={ink}
              fontFamily={fontFamily}
              fontSize={fitFontSize(footerCurve, 9.2, 26, 6.8)}
              fontWeight="700"
              letterSpacing="1.2"
            >
              <textPath href={`#${botPathId}`} startOffset="50%" textAnchor="middle">
                {truncateText(footerCurve, 32)}
              </textPath>
            </text>

            {seal.showStars && (
              <>
                <text x="24" y="71" fill={ink} fontSize="11" textAnchor="middle">
                  ★
                </text>
                <text x="216" y="71" fill={ink} fontSize="11" textAnchor="middle">
                  ★
                </text>
              </>
            )}

            <text
              x="120"
              y={dateText ? 61 : 67}
              fill={ink}
              fontFamily={fontFamily}
              fontSize={fitFontSize(centerLabel, 13.5, 14, 8.5)}
              fontWeight="900"
              letterSpacing="1.2"
              textAnchor="middle"
            >
              {truncateText(centerLabel, 22)}
            </text>
            {dateText && (
              <text
                x="120"
                y="76"
                fill={ink}
                fontFamily='"JetBrains Mono", ui-monospace, monospace'
                fontSize={seal.dateMode === 'blank' ? 8 : 9.4}
                fontWeight="700"
                textAnchor="middle"
              >
                {dateText}
              </text>
            )}
            {detailLines.length > 0 && (
              <text
                x="120"
                y="88"
                fill={ink}
                fontFamily='"JetBrains Mono", ui-monospace, monospace'
                fontSize={fitFontSize(detailLines[0], 6.8, 26, 5.4)}
                fontWeight="700"
                textAnchor="middle"
              >
                {truncateText(
                  detailLines.filter((l) => l !== settings.branchLocation).slice(0, 2).join(' · ') ||
                    detailLines[0],
                  34,
                )}
              </text>
            )}
          </g>
        </svg>
      </div>
    );
  }

  // 4. Rectangular, Rounded & Badge stamps (clean SVG vector layout)
  const isBadge = seal.shape === 'badge';
  const rx = seal.shape === 'rounded' ? 12 : seal.shape === 'badge' ? 6 : 2;
  const maxLines = Math.min(4, detailLines.length);

  // Dynamically compute SVG height so every enabled field has breathing room
  let cursorY = isBadge ? 38 : 22;
  const headerY = isBadge ? 20 : cursorY;
  if (!isBadge) cursorY += 13;
  const subHeaderY = subHeader ? (isBadge ? cursorY + 2 : cursorY) : 0;
  if (subHeader) cursorY += 11;
  const topDividerY = !isBadge ? cursorY - 3 : 0;
  if (!isBadge) cursorY += 6;
  const centerY = cursorY + 12;
  cursorY += 21;
  const dateY = dateText ? cursorY + 4 : 0;
  if (dateText) cursorY += 14;
  const detailsStartY = cursorY + 2;
  if (maxLines > 0) cursorY += maxLines * 11 + 2;
  const signLineY = seal.showSignatureLine ? cursorY + 11 : 0;
  if (seal.showSignatureLine) cursorY += 18;
  const footerY = seal.customFooter ? cursorY + 8 : 0;
  if (seal.customFooter) cursorY += 14;
  const totalH = Math.max(92, cursorY + 10);

  return (
    <div
      className={`inline-flex items-center justify-center select-none ${className}`}
      data-digital-seal={seal.shape}
    >
      <svg
        width={baseWidthPx}
        height={Math.round((totalH / 240) * baseWidthPx)}
        viewBox={`0 0 240 ${totalH}`}
        role="img"
        aria-label={centerLabel}
        style={{
          transform: transformValue,
          opacity,
          printColorAdjust: 'exact',
          WebkitPrintColorAdjust: 'exact',
        }}
        className="overflow-visible"
      >
        <defs>
          {distressFilterDef}
          {hasLogo && (
            <clipPath id={clipLogoId}>
              <rect x="13" y={isBadge ? 5 : 10} width="20" height="20" rx="3" />
            </clipPath>
          )}
        </defs>
        <g filter={useDistress ? `url(#${filterId})` : undefined}>
          {/* Outer frame */}
          <rect
            x="4"
            y="4"
            width="232"
            height={totalH - 8}
            rx={rx}
            fill="none"
            stroke={ink}
            strokeWidth={border.outerWidth}
            strokeDasharray={border.dasharray}
          />
          {border.hasInner && !isBadge && (
            <rect
              x="9"
              y="9"
              width="222"
              height={totalH - 18}
              rx={Math.max(1, rx - 3)}
              fill="none"
              stroke={ink}
              strokeWidth={border.innerWidth}
            />
          )}

          {/* Badge solid top band */}
          {isBadge && (
            <path
              d={`M 4,${4 + rx} Q 4,4 ${4 + rx},4 L ${236 - rx},4 Q 236,4 236,${4 + rx} L 236,30 L 4,30 Z`}
              fill={ink}
            />
          )}

          {hasLogo && (
            <image
              href={settings.logoUrl}
              x="13"
              y={isBadge ? 5 : 10}
              width="20"
              height="20"
              preserveAspectRatio="xMidYMid contain"
              clipPath={`url(#${clipLogoId})`}
              opacity={isBadge ? 0.95 : 0.85}
            />
          )}

          {/* Header / Store Name */}
          <text
            x={hasLogo ? 128 : 120}
            y={headerY}
            fill={isBadge ? '#ffffff' : ink}
            fontFamily={fontFamily}
            fontSize={fitFontSize(headerText, 11.4, hasLogo ? 22 : 26, 7.6)}
            fontWeight="800"
            letterSpacing="0.8"
            textAnchor="middle"
          >
            {truncateText(headerText, 34)}
          </text>

          {subHeader && (
            <text
              x="120"
              y={subHeaderY}
              fill={ink}
              fontFamily={fontFamily}
              fontSize={fitFontSize(subHeader.toUpperCase(), 7.8, 30, 6)}
              fontWeight="700"
              letterSpacing="0.7"
              textAnchor="middle"
            >
              {truncateText(subHeader.toUpperCase(), 38)}
            </text>
          )}

          {!isBadge && (
            <line
              x1="18"
              y1={topDividerY}
              x2="222"
              y2={topDividerY}
              stroke={ink}
              strokeWidth="0.9"
              strokeOpacity="0.65"
            />
          )}

          {/* Center Stamp Label */}
          <text
            x="120"
            y={centerY}
            fill={ink}
            fontFamily={fontFamily}
            fontSize={fitFontSize(centerLabel, 14.5, 16, 9.2)}
            fontWeight="900"
            letterSpacing="1.6"
            textAnchor="middle"
          >
            {truncateText(centerLabel, 24)}
          </text>

          {/* Date line */}
          {dateText && (
            <text
              x="120"
              y={dateY}
              fill={ink}
              fontFamily='"JetBrains Mono", ui-monospace, monospace'
              fontSize={seal.dateMode === 'blank' ? 8.2 : 9.6}
              fontWeight="700"
              letterSpacing="0.4"
              textAnchor="middle"
            >
              {dateText}
            </text>
          )}

          {/* Business metadata lines */}
          {detailLines.slice(0, maxLines).map((line, i) => (
            <text
              key={i}
              x="120"
              y={detailsStartY + i * 11}
              fill={ink}
              fontFamily='"JetBrains Mono", ui-monospace, monospace'
              fontSize={fitFontSize(line, 7.6, 30, 6)}
              fontWeight="600"
              textAnchor="middle"
            >
              {truncateText(line, 40)}
            </text>
          ))}

          {/* Optional inline Signature line */}
          {seal.showSignatureLine && (
            <g>
              <text
                x="22"
                y={signLineY}
                fill={ink}
                fontFamily={fontFamily}
                fontSize="7.4"
                fontWeight="700"
              >
                SIGN:
              </text>
              <line
                x1="49"
                y1={signLineY + 1}
                x2="216"
                y2={signLineY + 1}
                stroke={ink}
                strokeWidth="0.9"
              />
            </g>
          )}

          {/* Optional custom footer */}
          {seal.customFooter && (
            <>
              <line
                x1="18"
                y1={footerY - 9}
                x2="222"
                y2={footerY - 9}
                stroke={ink}
                strokeWidth="0.7"
                strokeOpacity="0.55"
              />
              <text
                x="120"
                y={footerY}
                fill={ink}
                fontFamily={fontFamily}
                fontSize={fitFontSize(seal.customFooter.toUpperCase(), 7.2, 34, 5.6)}
                fontWeight="800"
                letterSpacing="0.8"
                textAnchor="middle"
              >
                {truncateText(seal.customFooter.toUpperCase(), 42)}
              </text>
            </>
          )}
        </g>
      </svg>
    </div>
  );
}
