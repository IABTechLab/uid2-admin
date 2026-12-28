package com.uid2.admin.auth;

import io.vertx.core.Handler;
import io.vertx.core.http.HttpHeaders;
import io.vertx.core.http.HttpMethod;
import io.vertx.core.http.HttpServerRequest;
import io.vertx.ext.web.RoutingContext;

import java.net.URI;
import java.util.Set;

/**
 * Rejects state-changing requests authenticated by the session cookie unless they come from Admin's own pages.
 * Bearer-token callers have no session user, so they pass through.
 */
public class SameOriginHandler implements Handler<RoutingContext> {
    private static final Set<HttpMethod> SAFE_METHODS = Set.of(HttpMethod.GET, HttpMethod.HEAD, HttpMethod.OPTIONS);

    private final String adminOrigin;

    /**
     * @param adminUrl any URL on Admin's public host; TLS ends at the load balancer, so requests don't carry the public scheme.
     */
    public SameOriginHandler(String adminUrl) {
        this.adminOrigin = adminUrl == null ? null : originOf(URI.create(adminUrl));
    }

    @Override
    public void handle(RoutingContext rc) {
        if (rc.user() == null || SAFE_METHODS.contains(rc.request().method()) || isSameOrigin(rc.request())) {
            rc.next();
        } else {
            rc.response().setStatusCode(403).end();
        }
    }

    private boolean isSameOrigin(HttpServerRequest request) {
        String fetchSite = request.getHeader("Sec-Fetch-Site");
        if (fetchSite != null) {
            return "same-origin".equals(fetchSite);
        }
        return adminOrigin != null && adminOrigin.equals(request.getHeader(HttpHeaders.ORIGIN));
    }

    private static String originOf(URI uri) {
        return uri.getScheme() + "://" + uri.getAuthority();
    }
}
