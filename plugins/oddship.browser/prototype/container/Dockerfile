# Context: prototype/. Offline assembly only. A reviewed local base must already
# contain Google Chrome, Xvfb, Python >=3.12 and GdkPixbuf with JPEG support.
ARG BASE
FROM ${BASE}
USER 0:0
RUN --network=none test -x /opt/google/chrome/chrome && test -x /usr/bin/Xvfb && \
    /usr/bin/python3 -I -B -c 'import sys,ctypes; assert sys.version_info >= (3,12); ctypes.CDLL("libgdk_pixbuf-2.0.so.0")' && \
    mkdir -m 755 /gate && touch /gate/connect /gate/lease
COPY --chmod=0444 x11.py container/display.py /opt/display/
USER 65534:65534
WORKDIR /opt/display
STOPSIGNAL SIGTERM
ENTRYPOINT ["/usr/bin/python3", "-I", "-B", "/opt/display/display.py"]
CMD []
