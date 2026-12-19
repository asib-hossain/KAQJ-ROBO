CREATE TABLE `device_status` (
        `robot_id` text PRIMARY KEY NOT NULL,
        `battery_percent` integer,
        `connectivity` text DEFAULT 'unknown' NOT NULL,
        `firmware_version` text,
        `uptime_seconds` integer,
        `last_seen_at` integer,
        `payload` text,
        `updated_at` integer DEFAULT (unixepoch()) NOT NULL,
        FOREIGN KEY (`robot_id`) REFERENCES `robots`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `firmware_releases` (
        `id` text PRIMARY KEY NOT NULL,
        `version` text NOT NULL,
        `channel` text DEFAULT 'stable' NOT NULL,
        `release_notes` text,
        `artifact_url` text NOT NULL,
        `checksum_sha256` text NOT NULL,
        `published_at` integer,
        `created_at` integer DEFAULT (unixepoch()) NOT NULL,
        `updated_at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `firmware_releases_version_unique` ON `firmware_releases` (`version`);--> statement-breakpoint
CREATE INDEX `firmware_releases_channel_idx` ON `firmware_releases` (`channel`);--> statement-breakpoint
CREATE TABLE `hardware_profiles` (
        `id` text PRIMARY KEY NOT NULL,
        `name` text NOT NULL,
        `version` integer DEFAULT 1 NOT NULL,
        `description` text,
        `config` text NOT NULL,
        `schema_version` integer DEFAULT 1 NOT NULL,
        `is_template` integer DEFAULT false NOT NULL,
        `source_profile_id` text,
        `created_by` text,
        `created_at` integer DEFAULT (unixepoch()) NOT NULL,
        `updated_at` integer DEFAULT (unixepoch()) NOT NULL,
        FOREIGN KEY (`source_profile_id`) REFERENCES `hardware_profiles`(`id`) ON UPDATE no action ON DELETE set null,
        FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `hardware_profiles_name_version_unique` ON `hardware_profiles` (`name`,`version`);--> statement-breakpoint
CREATE INDEX `hardware_profiles_template_idx` ON `hardware_profiles` (`is_template`);--> statement-breakpoint
CREATE TABLE `orders` (
        `id` text PRIMARY KEY NOT NULL,
        `order_number` text NOT NULL,
        `user_id` text NOT NULL,
        `robot_id` text,
        `status` text DEFAULT 'pending' NOT NULL,
        `items` text NOT NULL,
        `subtotal_minor` integer NOT NULL,
        `currency` text DEFAULT 'BDT' NOT NULL,
        `notes` text,
        `created_at` integer DEFAULT (unixepoch()) NOT NULL,
        `updated_at` integer DEFAULT (unixepoch()) NOT NULL,
        FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict,
        FOREIGN KEY (`robot_id`) REFERENCES `robots`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `orders_order_number_unique` ON `orders` (`order_number`);--> statement-breakpoint
CREATE INDEX `orders_user_idx` ON `orders` (`user_id`);--> statement-breakpoint
CREATE INDEX `orders_status_idx` ON `orders` (`status`);--> statement-breakpoint
CREATE TABLE `products` (
        `id` text PRIMARY KEY NOT NULL,
        `sku` text NOT NULL,
        `name` text NOT NULL,
        `description` text,
        `price_minor` integer NOT NULL,
        `currency` text DEFAULT 'BDT' NOT NULL,
        `stock` integer DEFAULT 0 NOT NULL,
        `is_active` integer DEFAULT true NOT NULL,
        `created_at` integer DEFAULT (unixepoch()) NOT NULL,
        `updated_at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `products_sku_unique` ON `products` (`sku`);--> statement-breakpoint
CREATE TABLE `robot_pairings` (
        `id` text PRIMARY KEY NOT NULL,
        `robot_id` text NOT NULL,
        `user_id` text NOT NULL,
        `status` text DEFAULT 'active' NOT NULL,
        `paired_at` integer DEFAULT (unixepoch()) NOT NULL,
        `unpaired_at` integer,
        FOREIGN KEY (`robot_id`) REFERENCES `robots`(`id`) ON UPDATE no action ON DELETE cascade,
        FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `robot_pairings_robot_user_unique` ON `robot_pairings` (`robot_id`,`user_id`);--> statement-breakpoint
CREATE INDEX `robot_pairings_user_idx` ON `robot_pairings` (`user_id`);--> statement-breakpoint
CREATE TABLE `robots` (
        `id` text PRIMARY KEY NOT NULL,
        `device_id` text NOT NULL,
        `model` text,
        `name` text,
        `status` text DEFAULT 'inactive' NOT NULL,
        `created_at` integer DEFAULT (unixepoch()) NOT NULL,
        `updated_at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `robots_device_id_unique` ON `robots` (`device_id`);--> statement-breakpoint
CREATE INDEX `robots_status_idx` ON `robots` (`status`);--> statement-breakpoint
CREATE TABLE `site_settings` (
        `key` text PRIMARY KEY NOT NULL,
        `value` text NOT NULL,
        `description` text,
        `updated_by` text,
        `updated_at` integer DEFAULT (unixepoch()) NOT NULL,
        FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `users` (
        `id` text PRIMARY KEY NOT NULL,
        `email` text NOT NULL,
        `phone` text,
        `name` text NOT NULL,
        `role` text DEFAULT 'customer' NOT NULL,
        `password_hash` text,
        `created_at` integer DEFAULT (unixepoch()) NOT NULL,
        `updated_at` integer DEFAULT (unixepoch()) NOT NULL,
        CONSTRAINT "users_role_check" CHECK("users"."role" in ('customer', 'owner'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_email_unique` ON `users` (`email`);--> statement-breakpoint
CREATE INDEX `users_role_idx` ON `users` (`role`);
