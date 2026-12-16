-- Lieferschein-Entwürfe, die vor 0443 angelegt wurden, haben keine eigene Lieferanschrift (#2433). Bisher galt beim
-- Festschreiben die der Auftragsbestätigung; die bekommen sie jetzt, sonst stünde ab hier die des Kunden darauf.
SELECT set_config('haben.actor', 'system:migration', true);
--> statement-breakpoint
UPDATE delivery_note_drafts d
   SET delivery_address = o.document -> 'deliveryAddress'
  FROM order_confirmations o
 WHERE o.id = d.order_confirmation_id
   AND d.delivery_address IS NULL
   AND jsonb_typeof(o.document -> 'deliveryAddress') = 'object';
