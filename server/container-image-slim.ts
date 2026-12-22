// The last part of a bot desktop's image recipe: Chromium in place of Firefox, what the desktop never uses taken out, and
// the result copied into one layer. Removing files in a later layer frees nothing, so the image is rebuilt from an empty
// one: a second stage that copies the first one's whole filesystem, and states again what an empty base does not carry.
export interface SlimImageInput {
  /** `name="value"` pairs for the image's LABEL. */
  labels: string[];
  /** The stage name the recipe above this part was given (`FROM … AS <stage>`). */
  stage: string;
}

/** Chromium cannot make its own sandbox inside the hardened container (capabilities dropped, no user namespaces): the
 * desktop is the sandbox. The driver passes the same when it launches Chromium itself. */
const CHROMIUM_FLAGS = "--no-sandbox --test-type --no-first-run --no-default-browser-check --password-store=basic";

/** The base image's own Python 3.13 and its virtualenv only ever installed the driver, which is one binary by now;
 * supervisor and the viewer's websockify run on Debian's Python and are kept. Node.js and cpp stay: bots use them. */
const PYTHON_313 = ["idle", "idle3", "idle3.13", "pip", "pip3", "pip3.13", "pydoc", "pydoc3", "pydoc3.13", "python", "python-config", "python3", "python3-config", "python3.13", "python3.13-config"];

export function slimImageDockerfile(input: SlimImageInput): string {
  return `RUN set -eux; \\
    apt-get update; \\
    apt-get install -y --no-install-recommends chromium; \\
    apt-get purge -y firefox-esr; \\
    apt-get --purge autoremove -y; \\
    printf '%s\\n' 'export CHROMIUM_FLAGS="$CHROMIUM_FLAGS ${CHROMIUM_FLAGS}"' > /etc/chromium.d/perseva; \\
    update-alternatives --set x-www-browser /usr/bin/chromium; \\
    if [ -f /home/cua/.config/xfce4/helpers.rc ]; then sed -i 's/^WebBrowser=.*/WebBrowser=chromium/' /home/cua/.config/xfce4/helpers.rc; fi; \\
    rm -rf /opt/venv /usr/local/lib/python3.13 /usr/local/lib/libpython3.13* /usr/local/lib/pkgconfig/python* /usr/local/include/python3.13 /usr/local/share/man/man1/python*; \\
    cd /usr/local/bin; rm -f ${PYTHON_313.join(" ")}; \\
    rm -rf /usr/share/doc/* /usr/share/man/* /var/lib/apt/lists/* /var/cache/apt/archives/*.deb /root/.cache /tmp/*; \\
    chromium --version; \\
    test -x /usr/bin/supervisord
FROM scratch
COPY --from=${input.stage} / /
USER root
WORKDIR /home/cua
ENV PATH=/usr/local/bin:/usr/local/sbin:/usr/sbin:/usr/bin:/sbin:/bin \\
    DEBIAN_FRONTEND=noninteractive \\
    HOME=/home/cua \\
    DISPLAY=:1 \\
    DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/1000/bus \\
    VNC_PORT=5901 \\
    NOVNC_PORT=6901 \\
    VNC_RESOLUTION=1280x900 \\
    VNC_COL_DEPTH=24
EXPOSE 5901 6901
CMD ["/usr/bin/supervisord", "-c", "/etc/supervisor/supervisord.conf"]
LABEL ${input.labels.join(" \\\n      ")}
`;
}
