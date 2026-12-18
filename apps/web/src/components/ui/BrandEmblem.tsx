// Dynamic site logo component rendering uploaded SiteBranding logo with geometric BrandEmblem fallback.
import { useEffect, useState } from 'react';

export function BrandEmblem({ size = 32 }: { size?: number }) {
  return (
    <span
      className="inline-flex items-center justify-center rounded-xl bg-primary-soft text-primary border border-primary-border shrink-0"
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 32 32"
        width={Math.round(size * 0.72)}
        height={Math.round(size * 0.72)}
        fill="none"
      >
        <path
          d="M16 3L27.5 9.6V22.4L16 29L4.5 22.4V9.6L16 3Z"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinejoin="round"
        />
        <path
          d="M16 9.5L22 13V19L16 22.5L10 19V13L16 9.5Z"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
        <path
          d="M16 3V9.5M27.5 22.4L22 19M4.5 22.4L10 19"
          stroke="currentColor"
          strokeWidth="2.2"
        />
      </svg>
    </span>
  );
}

export function SiteBrandLogo(props: {
  logoUrl: string | null | undefined;
  siteName: string;
  size?: number;
}) {
  const size = props.size ?? 32;
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [props.logoUrl]);

  if (!props.logoUrl || failed) {
    return <BrandEmblem size={size} />;
  }

  return (
    <span
      className="inline-flex items-center justify-center rounded-xl overflow-hidden border border-border-subtle bg-surface shrink-0"
      style={{ width: size, height: size }}
    >
      <img
        src={props.logoUrl}
        alt={props.siteName}
        onError={() => setFailed(true)}
        className="w-full h-full object-contain"
      />
    </span>
  );
}
