import json, re, sys
import os
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
P=os.path.join(ROOT,'design'); A=ROOT
tok=json.load(open(P+'/tokens.json'))
tcss=open(P+'/tokens.css').read().split('\n',1)[1]
light=[f"--{t['name']}: {t['value']['light']};" for t in tok['color']['tokens']]+[f"--{t['name']}: {t['value']['light']};" for t in tok['shadow']['tokens']]
auto="@media (prefers-color-scheme: light) { :root:not([data-theme]) { "+" ".join(light)+" } }\n"
b=open(P+'/components/bundle.css').read()
b=re.sub(r'@import[^\n]*\n','',b)
b=b.replace('html, body { margin: 0; background: var(--bg); color: var(--ink); font-family: var(--font-sans); -webkit-font-smoothing: antialiased; }\nbody { padding: 16px; }\n','')
b=b.split('/* ---------- Aperçus côte à côte')[0]
app=open(A+'/src/app.css').read()
js=open(P+'/components/bundle.js').read()
data=open(A+'/src/data.js').read(); ui=open(A+'/src/app.js').read()
for s in (js,data,ui): assert '</script' not in s
html=f'''<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>RailRadar</title>
<meta name="claude:search" content="RailRadar est une app web de suivi du trafic ferroviaire en France : retards, suppressions et messages de perturbation lus dans les flux open data temps réel. On y suit des gares, trajets et trains favoris, on parcourt une carte du réseau, les gares autour de soi et un historique. Interface sombre ardoise avec accents prune et magenta, façon widget.">
<meta name="theme-color" content="#121722">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="RailRadar">
<link rel="apple-touch-icon" href="icon-180.png">
<link rel="manifest" href="manifest.webmanifest">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,400..900&family=Figtree:wght@400;500;600;700;800&family=IBM+Plex+Mono:wght@500;600&display=swap">
<style>
{tcss}{auto}{b}{app}</style>
</head>
<body>
<div class="shell">
  <header class="top"><a class="brand" id="brand" href="#accueil" style="color:inherit;text-decoration:none" aria-label="RailRadar, accueil"></a><span class="grow"></span>
    <button class="srcbtn" id="srcbtn" onclick="location.hash='reglages'" aria-label="Source et heure des données"></button>
    <button class="rr-iconbtn" id="pip" aria-label="Fenêtre flottante" title="Fenêtre flottante (reste au-dessus des autres)" style="width:40px;height:40px" hidden></button>
    <button class="rr-iconbtn" id="refresh" aria-label="Actualiser" style="width:40px;height:40px"></button></header>
  <nav class="nav" id="nav" aria-label="Navigation"></nav>
  <main id="main" aria-live="polite"></main>
</div>
<div class="scrim" id="scrim" hidden></div>
<aside class="sheet" id="sheet" hidden role="dialog" aria-modal="true"></aside>
<div class="toast" id="toast" role="status"></div>
<script>
{js}
</script>
<script>
const {{ icon, mark }} = window.RailRadar;
{data}
{ui}
</script>
</body>
</html>
'''
open(A+'/index.html','w').write(html)
print(len(html))
