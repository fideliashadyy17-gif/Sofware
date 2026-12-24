package studio.agent.mobile;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Donne à l'interface, et à elle seule, l'adresse et le jeton du noyau. */
@CapacitorPlugin(name = "Studio")
public class StudioPlugin extends Plugin {
    @PluginMethod
    public void link(PluginCall call) {
        Engine e = Engine.get(getContext());
        e.port.whenComplete((port, x) -> { if (x != null) { call.reject("Le noyau n’a pas démarré : " + x.getMessage()); return; } JSObject r = new JSObject(); r.put("port", port); r.put("token", e.token); call.resolve(r); });
    }
}
