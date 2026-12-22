-- Vor der neuen Spalte an company (#1439, 0557): Drizzle wendet alle ausstehenden Migrationen in einer Transaktion an.
-- Hat eine frühere davon company geändert (etwa 0555_belegtexte), wartet company_transition_complete (0482, DEFERRABLE
-- INITIALLY DEFERRED) noch auf den Commit, und ALTER TABLE scheitert mit „cannot ALTER TABLE "company" because it has
-- pending trigger events“. Die Prüfung deshalb hier vorziehen und danach wieder zurückstellen: Beim Wechsel auf IMMEDIATE
-- prüft PostgreSQL rückwirkend, was sonst erst am Ende der Transaktion geprüft würde, und Constraint-Trigger feuern dann
-- mit (https://www.postgresql.org/docs/18/sql-set-constraints.html). Ohne ausstehende Änderung an company tut es nichts.
SET CONSTRAINTS company_transition_complete IMMEDIATE;
--> statement-breakpoint
SET CONSTRAINTS company_transition_complete DEFERRED;
