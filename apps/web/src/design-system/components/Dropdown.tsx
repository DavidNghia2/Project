import React, { useState, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, m } from 'motion/react';
import { useSafeReducedMotion } from '../motion/hooks';
import { MOTION_OVERLAY } from '../motion/tokens';

export interface DropdownItem {
  id?: string;
  label?: React.ReactNode;
  icon?: React.ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  danger?: boolean;
  divider?: boolean;
}

export interface DropdownProps {
  trigger: React.ReactNode;
  items: DropdownItem[];
  align?: 'left' | 'right';
  placement?: 'bottom' | 'top';
  width?: string;
  className?: string;
  /**
   * Renders the menu inside `document.body` with fixed viewport coordinates so it never
   * gets clipped inside `overflow-x-auto` tables or `overflow-hidden` cards.
   */
  portal?: boolean;
  disabled?: boolean;
}

interface PortalCoords {
  top: number;
  left?: number;
  right?: number;
  resolvedPlacement: 'bottom' | 'top';
}

const ESTIMATED_MENU_HEIGHT = 210;
const VIEWPORT_EDGE_PADDING = 8;

export const Dropdown: React.FC<DropdownProps> = ({
  trigger,
  items,
  align = 'right',
  placement = 'bottom',
  width = 'w-52',
  className = '',
  portal = false,
  disabled = false,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState<number>(-1);
  const [portalCoords, setPortalCoords] = useState<PortalCoords | null>(null);
  const shouldReduceMotion = useSafeReducedMotion();
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const actionableItems = items.filter((item) => !item.divider && !item.disabled);

  const computePortalCoords = useCallback((): PortalCoords | null => {
    if (!portal || !triggerRef.current || typeof window === 'undefined') return null;
    const rect = triggerRef.current.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    const resolvedPlacement: 'bottom' | 'top' =
      placement === 'top' || (spaceBelow < ESTIMATED_MENU_HEIGHT && spaceAbove > spaceBelow)
        ? 'top'
        : 'bottom';

    const top =
      resolvedPlacement === 'bottom'
        ? Math.min(rect.bottom + 6, window.innerHeight - VIEWPORT_EDGE_PADDING)
        : Math.max(rect.top - 6, VIEWPORT_EDGE_PADDING);

    if (align === 'right') {
      const right = Math.max(VIEWPORT_EDGE_PADDING, window.innerWidth - rect.right);
      return { top, right, resolvedPlacement };
    }

    const left = Math.max(VIEWPORT_EDGE_PADDING, rect.left);
    return { top, left, resolvedPlacement };
  }, [align, placement, portal]);

  const close = useCallback(() => {
    setIsOpen(false);
    setHighlightedIndex(-1);
  }, []);

  const openMenu = useCallback(
    (initialHighlight = -1) => {
      if (disabled) return;
      if (portal) {
        setPortalCoords(computePortalCoords());
      }
      setIsOpen(true);
      setHighlightedIndex(initialHighlight);
    },
    [computePortalCoords, disabled, portal]
  );

  const toggle = () => {
    if (disabled) return;
    if (isOpen) {
      close();
    } else {
      openMenu(-1);
    }
  };

  // Handle outside click (checking both trigger container and portaled menu)
  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        containerRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      close();
    };
    const handleViewportChange = () => {
      if (portal) close();
    };
    document.addEventListener('pointerdown', handlePointerDown);
    if (portal) {
      window.addEventListener('scroll', handleViewportChange, true);
      window.addEventListener('resize', handleViewportChange);
    }
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      if (portal) {
        window.removeEventListener('scroll', handleViewportChange, true);
        window.removeEventListener('resize', handleViewportChange);
      }
    };
  }, [isOpen, close, portal]);

  // Keyboard navigation
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (!isOpen) {
      if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openMenu(0);
      }
      return;
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      close();
      triggerRef.current?.querySelector<HTMLElement>('button, [tabindex="0"]')?.focus();
      return;
    }

    if (e.key === 'ArrowDown' && actionableItems.length > 0) {
      e.preventDefault();
      setHighlightedIndex((prev) => (prev + 1) % actionableItems.length);
    } else if (e.key === 'ArrowUp' && actionableItems.length > 0) {
      e.preventDefault();
      setHighlightedIndex((prev) => (prev <= 0 ? actionableItems.length - 1 : prev - 1));
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (highlightedIndex >= 0 && highlightedIndex < actionableItems.length) {
        const item = actionableItems[highlightedIndex];
        if (!item.disabled && item.onClick) {
          item.onClick();
          close();
        }
      }
    }
  };

  const resolvedPlacement = portal ? (portalCoords?.resolvedPlacement ?? placement) : placement;

  const menuContent = (
    <AnimatePresence>
      {isOpen && (
        <m.div
          ref={menuRef}
          role="menu"
          aria-orientation="vertical"
          onKeyDown={handleKeyDown}
          initial={shouldReduceMotion ? { opacity: 0 } : MOTION_OVERLAY.popover.initial}
          animate={MOTION_OVERLAY.popover.animate}
          exit={shouldReduceMotion ? { opacity: 0 } : MOTION_OVERLAY.popover.exit}
          transition={MOTION_OVERLAY.popover.transition}
          style={
            portal && portalCoords
              ? {
                  position: 'fixed',
                  top: portalCoords.top,
                  left: portalCoords.left,
                  right: portalCoords.right,
                  transform: resolvedPlacement === 'top' ? 'translateY(-100%)' : undefined,
                }
              : undefined
          }
          className={`
            ${portal ? 'z-[70]' : 'absolute z-50 mt-1.5'} ${width} max-w-[calc(100vw-1.5rem)] rounded-lg bg-white border border-[#CBD5E1] shadow-lg
            py-1 text-sm outline-none
            ${
              !portal
                ? align === 'right'
                  ? 'right-0 origin-top-right'
                  : 'left-0 origin-top-left'
                : align === 'right'
                ? 'origin-top-right'
                : 'origin-top-left'
            }
            ${!portal ? (resolvedPlacement === 'top' ? 'bottom-full mb-1.5' : 'top-full') : ''}
          `}
        >
          {items.map((item, idx) => {
            if (item.divider) {
              return (
                <div
                  key={`divider-${idx}`}
                  className="my-1 border-t border-[#E2E8F0]"
                  role="separator"
                />
              );
            }

            const actionableIdx = actionableItems.indexOf(item);
            const isHighlighted = actionableIdx === highlightedIndex;

            return (
              <button
                key={item.id || `item-${idx}`}
                ref={(el) => {
                  itemRefs.current[idx] = el;
                }}
                type="button"
                role="menuitem"
                disabled={item.disabled}
                onClick={() => {
                  if (item.disabled) return;
                  item.onClick?.();
                  close();
                }}
                className={`
                  w-full flex items-center gap-2.5 px-3 min-h-11 sm:min-h-8 py-2 text-sm sm:text-xs font-medium text-left transition-colors duration-150 cursor-pointer
                  ${
                    item.disabled
                      ? 'text-[#94A3B8] cursor-not-allowed bg-transparent'
                      : item.danger
                      ? isHighlighted
                        ? 'bg-[#FEF2F2] text-[#DC2626]'
                        : 'text-[#DC2626] hover:bg-[#FEF2F2]'
                      : isHighlighted
                      ? 'bg-[#F1F5F9] text-[#0F172A]'
                      : 'text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0F172A]'
                  }
                `}
              >
                {item.icon && (
                  <span className="w-4 h-4 shrink-0 flex items-center justify-center">
                    {item.icon}
                  </span>
                )}
                <span className="flex-1 truncate">{item.label}</span>
              </button>
            );
          })}
        </m.div>
      )}
    </AnimatePresence>
  );

  return (
    <div
      ref={containerRef}
      onKeyDown={handleKeyDown}
      className={`relative inline-block text-left font-sans ${className}`}
    >
      <div
        ref={triggerRef}
        role={disabled ? undefined : 'button'}
        tabIndex={disabled ? -1 : 0}
        onClick={toggle}
        onKeyDown={(e) => {
          if (disabled) return;
          if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
            if (e.target !== e.currentTarget && (e.target as HTMLElement).tagName === 'BUTTON') {
              return;
            }
            e.preventDefault();
            toggle();
          }
        }}
        className={
          disabled
            ? 'inline-flex items-center'
            : 'cursor-pointer inline-flex items-center rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-1'
        }
        aria-haspopup={disabled ? undefined : 'menu'}
        aria-expanded={disabled ? undefined : isOpen}
      >
        {trigger}
      </div>

      {portal && typeof document !== 'undefined'
        ? createPortal(menuContent, document.body)
        : menuContent}
    </div>
  );
};
