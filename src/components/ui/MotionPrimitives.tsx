import React from 'react';
import { motion } from 'motion/react';
import { cn } from '../../lib/cn';

export const EASE_SMOOTH = [0.22, 1, 0.36, 1] as const;

export const SPRING_SNAPPY = {
  type: 'spring' as const,
  stiffness: 420,
  damping: 34,
  mass: 0.8,
};

export const SPRING_GENTLE = {
  type: 'spring' as const,
  stiffness: 280,
  damping: 28,
  mass: 0.9,
};

/**
 * Smooth route-level page entrance wrapper.
 */
export function PageTransition({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, ease: EASE_SMOOTH }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

/**
 * Parent container that staggers its StaggerItem children smoothly on mount.
 */
export function StaggerContainer({
  children,
  className,
  staggerDelay = 0.045,
}: {
  children: React.ReactNode;
  className?: string;
  staggerDelay?: number;
}) {
  return (
    <motion.div
      initial="hidden"
      animate="visible"
      variants={{
        hidden: {},
        visible: {
          transition: {
            staggerChildren: staggerDelay,
            delayChildren: 0.02,
          },
        },
      }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

/**
 * Staggered card / list item child.
 */
export function StaggerItem({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <motion.div
      variants={{
        hidden: { opacity: 0, y: 12 },
        visible: {
          opacity: 1,
          y: 0,
          transition: { duration: 0.32, ease: EASE_SMOOTH },
        },
      }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

/**
 * Animated progress bar with smooth spring width interpolation.
 */
export function AnimatedProgressBar({
  percent,
  className,
  barClassName,
  ariaLabel = 'Progress',
}: {
  percent: number;
  className?: string;
  barClassName?: string;
  ariaLabel?: string;
}) {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(percent) ? percent : 0));
  return (
    <div
      role="progressbar"
      aria-label={ariaLabel}
      aria-valuenow={Math.round(clamped)}
      aria-valuemin={0}
      aria-valuemax={100}
      className={cn(
        'w-full h-1.5 bg-[#D4E6DF] dark:bg-[#26323B] overflow-hidden rounded-full',
        className
      )}
    >
      <motion.div
        className={cn('h-full bg-[#0E7C5D] dark:bg-[#47E2B5] rounded-full', barClassName)}
        initial={false}
        animate={{ width: `${clamped}%` }}
        transition={{ duration: 0.38, ease: EASE_SMOOTH }}
      />
    </div>
  );
}

/**
 * Smooth reveal block for secondary panels, tool drawers, and alerts.
 */
export function FadeScale({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.97, y: 6 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.97, y: 6 }}
      transition={{ duration: 0.22, ease: EASE_SMOOTH }}
      className={className}
    >
      {children}
    </motion.div>
  );
}
