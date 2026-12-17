import sys
out = sys.argv[1]
A = 'xmlns:android="http://schemas.android.com/apk/res/android"'
COND = 'android:fontFamily="sans-serif-condensed" android:textStyle="bold"'
MONO = 'android:fontFamily="monospace"'

def header(sz, small):
    t = f'''
        <LinearLayout android:layout_width="match_parent" android:layout_height="wrap_content" android:orientation="horizontal" android:gravity="center_vertical">
            <LinearLayout android:layout_width="0dp" android:layout_weight="1" android:layout_height="wrap_content" android:orientation="horizontal" android:gravity="center_vertical">
                <TextView android:id="@+id/title_from" android:layout_width="wrap_content" android:layout_height="wrap_content" android:maxLines="1" android:ellipsize="end" android:textColor="@color/ink" android:textSize="{sz}sp" {COND} android:letterSpacing="0.02" />
                <TextView android:id="@+id/title_arrow" android:layout_width="wrap_content" android:layout_height="wrap_content" android:layout_marginStart="5dp" android:layout_marginEnd="5dp" android:text="→" android:textColor="@color/brand" android:textSize="{sz-2}sp" android:textStyle="bold" />
                <TextView android:id="@+id/title_to" android:layout_width="wrap_content" android:layout_height="wrap_content" android:maxLines="1" android:ellipsize="end" android:textColor="@color/ink" android:textSize="{sz}sp" {COND} android:letterSpacing="0.02" />
            </LinearLayout>'''
    if not small:
        t += f'''
            <TextView android:id="@+id/time" android:layout_width="wrap_content" android:layout_height="wrap_content" android:layout_marginStart="6dp" android:paddingTop="4dp" android:paddingBottom="4dp" android:textColor="@color/faint" android:textSize="10sp" {MONO} />'''
    t += '''
            <ImageView android:id="@+id/settings" android:layout_width="22dp" android:layout_height="22dp" android:layout_marginStart="4dp" android:padding="3dp" android:src="@drawable/ic_settings" android:contentDescription="Réglages" />
        </LinearLayout>'''
    return t

def band(big, sub, pad, sublines, top=None):
    return f'''
        <LinearLayout android:id="@+id/band" android:layout_width="match_parent" android:layout_height="wrap_content" android:layout_marginTop="{top if top is not None else (6 if pad==10 else 8)}dp" android:orientation="vertical" android:background="@drawable/band_unknown" android:paddingStart="14dp" android:paddingEnd="14dp" android:paddingTop="{pad}dp" android:paddingBottom="{pad}dp">
            <TextView android:id="@+id/big" android:layout_width="match_parent" android:layout_height="wrap_content" android:maxLines="2" android:ellipsize="end" android:textColor="@color/on_status" android:textSize="{big}sp" {COND} android:lineSpacingMultiplier="0.92" />
            <TextView android:id="@+id/sub" android:layout_width="match_parent" android:layout_height="wrap_content" android:layout_marginTop="2dp" android:maxLines="{sublines}" android:ellipsize="end" android:textColor="@color/on_status_soft" android:textSize="{sub}sp" android:fontFamily="sans-serif-medium" />
        </LinearLayout>'''

def row(i, pad=5):
    return f'''
        <LinearLayout android:id="@+id/r{i}" android:layout_width="match_parent" android:layout_height="wrap_content" android:orientation="horizontal" android:gravity="center_vertical" android:paddingTop="{pad}dp" android:paddingBottom="{pad}dp">
            <ImageView android:id="@+id/r{i}_bar" android:layout_width="3dp" android:layout_height="26dp" android:src="@drawable/bar" android:scaleType="fitXY" android:visibility="invisible" />
            <TextView android:id="@+id/r{i}_t" android:layout_width="wrap_content" android:layout_height="wrap_content" android:layout_marginStart="10dp" android:textColor="@color/ink" android:textSize="24sp" {COND} />
            <LinearLayout android:layout_width="0dp" android:layout_weight="1" android:layout_height="wrap_content" android:layout_marginStart="10dp" android:orientation="vertical">
                <TextView android:id="@+id/r{i}_arr" android:layout_width="wrap_content" android:layout_height="wrap_content" android:maxLines="1" android:textColor="@color/ink" android:textSize="12sp" android:fontFamily="sans-serif-medium" android:textStyle="bold" />
                <TextView android:id="@+id/r{i}_k" android:layout_width="wrap_content" android:layout_height="wrap_content" android:maxLines="1" android:ellipsize="end" android:textColor="@color/muted" android:textSize="10sp" {MONO} />
            </LinearLayout>
            <TextView android:id="@+id/r{i}_note" android:layout_width="wrap_content" android:layout_height="wrap_content" android:layout_marginStart="8dp" android:maxLines="1" android:textColor="@color/st_ok" android:textSize="11sp" {MONO} android:textStyle="bold" />
        </LinearLayout>'''

def sep(i):
    return f'''
        <FrameLayout android:id="@+id/sep{i}" android:layout_width="match_parent" android:layout_height="1dp" android:background="@color/line" />'''

def other(i):
    return f'''
        <LinearLayout android:id="@+id/o{i}" android:layout_width="match_parent" android:layout_height="wrap_content" android:orientation="horizontal" android:gravity="center_vertical" android:paddingTop="2dp" android:paddingBottom="2dp">
            <TextView android:id="@+id/o{i}_dot" android:layout_width="wrap_content" android:layout_height="wrap_content" android:text="●" android:textSize="8sp" android:textColor="@color/st_ok" />
            <TextView android:id="@+id/o{i}_name" android:layout_width="0dp" android:layout_weight="1" android:layout_height="wrap_content" android:layout_marginStart="6dp" android:maxLines="1" android:ellipsize="end" android:textColor="@color/ink" android:textSize="12sp" android:fontFamily="sans-serif-medium" android:textStyle="bold" />
            <TextView android:id="@+id/o{i}_short" android:layout_width="wrap_content" android:layout_height="wrap_content" android:layout_marginStart="6dp" android:maxLines="1" android:textColor="@color/muted" android:textSize="11sp" android:fontFamily="sans-serif-medium" />
        </LinearLayout>'''

def wrap(body, pad):
    return f'''<?xml version="1.0" encoding="utf-8"?>
<!-- Généré par android/tools/layouts.py : modifier le script plutôt que ce fichier. -->
<FrameLayout {A} android:id="@+id/root" android:layout_width="match_parent" android:layout_height="match_parent" android:background="@drawable/widget_bg" android:padding="{pad}dp">
    <LinearLayout android:layout_width="match_parent" android:layout_height="match_parent" android:orientation="vertical">{body}
    </LinearLayout>
</FrameLayout>
'''

spacer = '''
        <FrameLayout android:layout_width="match_parent" android:layout_height="0dp" android:layout_weight="1" />'''

small = header(14, True) + band(22, 11, 10, 3) + spacer + f'''
        <TextView android:id="@+id/footer" android:layout_width="match_parent" android:layout_height="wrap_content" android:paddingTop="4dp" android:maxLines="1" android:textColor="@color/faint" android:textSize="10sp" {MONO} />'''
# Moyen (4×2) : tout doit tenir dans ~160 dp de haut, la hauteur la plus courante des lanceurs.
medium = header(16, False) + band(23, 12, 9, 1, top=6) + row(1, pad=2) + spacer
large = header(17, False) + band(30, 12, 12, 2) + '''
        <FrameLayout android:layout_width="match_parent" android:layout_height="6dp" />''' + row(1) + sep(1) + row(2) + sep(2) + row(3) + sep(3) + row(4) + f'''
        <TextView android:id="@+id/others_title" android:layout_width="wrap_content" android:layout_height="wrap_content" android:layout_marginTop="8dp" android:layout_marginBottom="3dp" android:text="AUTRES FAVORIS" android:textColor="@color/muted" android:textSize="10sp" {MONO} android:textStyle="bold" />''' + other(1) + other(2) + other(3) + spacer + f'''
        <LinearLayout android:layout_width="match_parent" android:layout_height="wrap_content" android:orientation="horizontal">
            <TextView android:layout_width="0dp" android:layout_weight="1" android:layout_height="wrap_content" android:text="Open data SNCF · outil indépendant" android:textColor="@color/faint" android:textSize="9sp" />
            <TextView android:layout_width="wrap_content" android:layout_height="wrap_content" android:text="Toucher pour ouvrir" android:textColor="@color/brand" android:textSize="9sp" />
        </LinearLayout>'''

loading = f'''<?xml version="1.0" encoding="utf-8"?>
<FrameLayout {A} android:layout_width="match_parent" android:layout_height="match_parent" android:background="@drawable/widget_bg" android:padding="14dp">
    <LinearLayout android:layout_width="match_parent" android:layout_height="wrap_content" android:layout_gravity="center_vertical" android:orientation="vertical">
        <TextView android:layout_width="wrap_content" android:layout_height="wrap_content" android:text="RAILRADAR" android:textColor="@color/ink" android:textSize="17sp" {COND} />
        <TextView android:layout_width="wrap_content" android:layout_height="wrap_content" android:layout_marginTop="4dp" android:text="@string/widget_description" android:textColor="@color/muted" android:textSize="12sp" />
    </LinearLayout>
</FrameLayout>
'''

for name, body, pad in [('widget_small', small, 12), ('widget_medium', medium, 12), ('widget_large', large, 14)]:
    open(f'{out}/{name}.xml', 'w').write(wrap(body, pad))
open(f'{out}/widget_loading.xml', 'w').write(loading)
