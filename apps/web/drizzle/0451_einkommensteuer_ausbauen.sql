-- Einkommensteuer ausgebaut (#2739): Haben liefert nur noch den Gewinn für Anlage S bzw. G. Weg fallen die Angaben zur
-- Einkommensteuererklärung, die Belege von ELSTER (VaSt) und die Berechtigungen für den Belegabruf. Die Prüfung der
-- anhängbaren Tabellen und die persönlichen Angaben bereinigt 0452.
DROP TABLE "brm_requests" CASCADE;--> statement-breakpoint
DROP TABLE "income_tax_inputs" CASCADE;--> statement-breakpoint
DROP TABLE "vast_belege" CASCADE;--> statement-breakpoint
DROP TABLE "vast_requests" CASCADE;