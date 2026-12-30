package com.acetal.platform.ledger;

import com.acetal.platform.common.BoundedBody;
import java.net.URI;
import java.security.Principal;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/platform/ledger")
@com.acetal.platform.modules.ModuleEndpoint("platform")
public class LedgerController {
    private final LedgerService service;

    public LedgerController(LedgerService service) {
        this.service = service;
    }

    @GetMapping
    public LedgerService.LedgerListResponse list(
            Principal principal,
            @RequestParam(defaultValue = "") String search,
            @RequestParam(defaultValue = "") String entryType,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "10") int pageSize) {
        return service.list(principal.getName(), search, entryType, page, pageSize);
    }

    @PostMapping
    public ResponseEntity<LedgerService.LedgerEntry> create(
            @BoundedBody(maxBytes = 4096, errorCode = "invalidLedgerInput")
                    @RequestBody
                    LedgerService.CreateLedgerInput input,
            Principal principal) {
        LedgerService.LedgerEntry created = service.create(input, principal.getName());
        return ResponseEntity.created(URI.create("/api/platform/ledger/" + created.id()))
                .body(created);
    }

    @PutMapping("/{id}")
    public LedgerService.LedgerEntry update(
            @PathVariable UUID id,
            @BoundedBody(maxBytes = 4096, errorCode = "invalidLedgerInput")
                    @RequestBody
                    LedgerService.UpdateLedgerInput input,
            Principal principal) {
        return service.update(id, input, principal.getName());
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@PathVariable UUID id, Principal principal) {
        service.delete(id, principal.getName());
    }
}
