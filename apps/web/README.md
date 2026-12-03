# Local dashboard

This is the first local product vertical slice. It is a small Python HTTP server over the existing Supabase/PostgREST SQL reporting views. It includes Overview, Advertising, Commerce, Profitability, Integration Center, CSV preview/commit, Sync History and Organization Settings screens.

Run it from the workspace root.

```powershell
python -B apps/web/server.py --port 4173
```

The local vertical slice can be tested end-to-end with `python -B scripts/local_dashboard.py --test`. Test mode exits and removes its disposable containers after the assertions. For an interactive session, run `python -B scripts/local_dashboard.py --port 4173` and keep that terminal open. Open `http://127.0.0.1:4173` and choose **Open fixture workspace**. The disposable launcher supplies the synthetic fixture session.
