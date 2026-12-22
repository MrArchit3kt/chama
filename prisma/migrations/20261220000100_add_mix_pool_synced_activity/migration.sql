-- ActivityAction : journalise chaque actualisation de la file d'un mix à
-- partir d'une photo du groupe (ou d'une liste de pseudos collée), avec le
-- détail des joueurs ajoutés/retirés en metadata.
ALTER TYPE "ActivityAction" ADD VALUE 'MIX_POOL_SYNCED';
