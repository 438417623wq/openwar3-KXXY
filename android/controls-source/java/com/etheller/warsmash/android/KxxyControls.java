package com.etheller.warsmash.android;

import android.app.Activity;
import android.content.Intent;
import android.view.MotionEvent;
import android.view.View;
import android.webkit.WebView;
import android.widget.FrameLayout;
import com.badlogic.gdx.Input;
import com.etheller.warsmash.input.touch.*;
import com.etheller.warsmash.viewer5.handlers.w3x.ui.GameOptions;
import org.json.JSONObject;
import org.json.JSONArray;

/** Host adapter only. RtsOverlay, its editors and state models are the original
 * KXXY 07a8f7c9 sources; WebView replaces AndroidLauncher's libGDX game surface. */
public final class KxxyControls {
    private final RtsOverlay overlay;
    private final TouchInputRouter router;
    private final WebView web;
    private boolean visible;
    public KxxyControls(Activity activity, WebView web, FrameLayout root) {
        this.web = web;
        GameOptions.get().load(activity);
        RtsOverlaySettings settings = new RtsOverlaySettings(activity);
        settings.loadInto(RtsOverlayState.get());
        RtsOverlayState.get().setRightButton(false);
        router = new TouchInputRouter(new TouchInputRouter.Sink() {
            public void key(int code, boolean down) {
                send("{\"type\":\"key\",\"key\":" + JSONObject.quote(Input.Keys.toString(code))
                    + ",\"code\":" + code + ",\"down\":" + down + "}");
            }
            public void mouse(int button) { send("{\"type\":\"mouse\",\"button\":" + button + "}"); }
            public void changed() { publish(); }
        });
        ControlScheme scheme = settings.scheme(ControlScheme.RTS);
        overlay = new RtsOverlay(activity, router, settings, new RtsOverlay.Listener() {
            public void onSchemeChanged(ControlScheme next) { router.setScheme(next); }
            public void onStateChanged() { publish(); }
        });
        root.addView(overlay, new FrameLayout.LayoutParams(-1, -1));
        overlay.setVisibility(View.GONE);
        router.setScheme(scheme); overlay.applyScheme(scheme);
    }
    private void send(String json) {
        web.evaluateJavascript("window.ow3NativeControls && window.ow3NativeControls(" + json + ")", null);
    }
    public String snapshot() {
        return snapshot(RtsOverlayState.get(), GameOptions.get(), router.scheme());
    }
    private static String snapshot(RtsOverlayState s, GameOptions o, ControlScheme scheme) {
        try {
            return new JSONObject().put("type", "state").put("scheme", scheme.iniValue)
                .put("panSpeed", s.panSpeed()).put("boxHoldMs", s.boxHoldMs()).put("viewZoom", s.viewZoom())
                .put("aspect", s.aspectRatio()).put("renderScale", s.renderScalePercent()).put("right", s.rightButton())
                .put("groupBarVisible", s.groupBarVisible()).put("shiftVisible", s.shiftVisible())
                .put("keyLayerVisible", s.keyLayerVisible()).put("haptic", s.hapticLevel())
                .put("rpgCompactStats", s.rpgCompactStats())
                .put("rpgJoystickScale", s.rpgJoystickScale()).put("rpgJoystickDeadzone", s.rpgJoystickDeadzone())
                .put("rpgFollowHoldSec", s.rpgFollowHoldSec()).put("rpgQuickCast", s.rpgQuickCast())
                .put("rpgInventoryCollapsed", s.rpgInventoryCollapsed()).put("rpgMultiboardHidden", s.rpgMultiboardHidden())
                .put("rpgCustomCommands", s.rpgCustomCommands()).put("rpgLayout", new JSONObject(s.rpgLayout().toJson()))
                .put("targetPriority", o.getTargetPriority()).put("creepPriority", o.getCreepPriority())
                .put("invertScreenDrag", o.isInvertScreenDrag()).toString();
        } catch (Exception e) { throw new IllegalStateException(e); }
    }
    public void publish() { if (router != null) send(snapshot()); }
    /** Browser uses the actual source book/catalog, not a second hand-written preset. */
    public String browserSnapshot() {
        return browserSnapshot(snapshot(), RtsOverlayState.get());
    }
    /** Launcher-only path: no WebView, overlay, or mutation of a live game's state. */
    public static String browserSnapshot(Activity activity) {
        RtsOverlaySettings prefs = new RtsOverlaySettings(activity);
        RtsOverlayState state = RtsOverlayState.forSnapshot();
        prefs.loadInto(state);
        GameOptions options = new GameOptions();
        options.load(activity);
        return browserSnapshot(snapshot(state, options, prefs.scheme(ControlScheme.RTS)), state);
    }
    private static String browserSnapshot(String snapshot, RtsOverlayState state) {
        try {
            JSONObject result = new JSONObject(snapshot);
            result.put("book",new JSONObject(state.book().toJson()));
            result.put("defaultLayout",new JSONObject(RtsKeyLayout.defaultLayout().toJson()));
            JSONArray catalog=new JSONArray(),themes=new JSONArray();
            for(String group:RtsKeyCatalog.groups()) for(RtsKeyCatalog.Entry entry:RtsKeyCatalog.of(group)) {
                RtsKeyBinding binding=new RtsKeyBinding(); binding.action=entry.action;
                JSONArray codes=new JSONArray(); if(binding.mainKeyCode()!=0)codes.put(binding.mainKeyCode());
                catalog.put(new JSONObject().put("group",RtsKeyCatalog.groupLabel(group)).put("label",entry.label)
                    .put("action",entry.action).put("codes",codes).put("icon",RtsIcons.impliedBy(entry.action)));
            }
            for(RtsKeySkin.Theme theme:RtsKeySkin.THEMES) themes.put(new JSONObject().put("id",theme.id).put("label",theme.label)
                .put("bg",theme.background).put("border",theme.border).put("fg",theme.text).put("down",theme.pressed).put("downFg",theme.pressedText));
            return result.put("catalog",catalog).put("themes",themes).toString();
        } catch(Exception e) { throw new IllegalStateException(e); }
    }
    /** Render the original 36 vector icons through their own Canvas implementation. */
    public static String browserIcons(android.content.Context context) throws Exception {
        JSONArray icons=new JSONArray();
        java.util.List<String> ids=new java.util.ArrayList<>();
        for(RtsIcons.Icon icon:RtsIcons.ALL)ids.add(icon.id);
        ids.addAll(RtsIcons.customIds(context));
        for(String id:ids) {
            android.graphics.Bitmap bitmap=android.graphics.Bitmap.createBitmap(72,72,android.graphics.Bitmap.Config.ARGB_8888);
            android.graphics.Canvas canvas=new android.graphics.Canvas(bitmap);
            android.graphics.Paint paint=new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
            if(RtsIcons.isCustom(id)) {
                android.graphics.Bitmap custom=RtsIcons.thumb(context,id);
                if(custom==null){bitmap.recycle();continue;}
                canvas.drawBitmap(custom,null,new android.graphics.RectF(0,0,72,72),paint);
            } else RtsIcons.draw(canvas,paint,id,36,36,60,0xffffffff);
            java.io.ByteArrayOutputStream bytes=new java.io.ByteArrayOutputStream();bitmap.compress(android.graphics.Bitmap.CompressFormat.PNG,100,bytes);bitmap.recycle();
            icons.put(new JSONObject().put("id",id).put("label",RtsIcons.labelOf(id)).put("custom",RtsIcons.isCustom(id))
                .put("url","data:image/png;base64,"+android.util.Base64.encodeToString(bytes.toByteArray(),android.util.Base64.NO_WRAP)));
        }
        return icons.toString();
    }
    public void visible(boolean show) {
        if (show == visible) return;
        visible = show; if (!show) release();
        overlay.setVisibility(show ? View.VISIBLE : View.GONE);
        if (show) publish();
    }
    public boolean dispatch(MotionEvent event) {
        return visible && overlay.handleEvent(event, web::dispatchTouchEvent);
    }
    public void release() { overlay.releaseAll(); router.releaseAll(); send("{\"type\":\"release\"}"); }
    public void activityResult(int request, Intent data) { overlay.onActivityResultFromHost(request, data); }
}
