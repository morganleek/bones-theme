import { store, withSyncEvent } from '@wordpress/interactivity';

/**
 * Fluent Forms relies on classic scripts + per-form inline config
 * (`window.fluent_form_<instance>`) printed in the footer, outside the router
 * region. The router doesn't execute those, so after a client-side navigation
 * we re-initialise any forms Fluent already knows about, and fall back to a
 * full page load when it doesn't (scripts/config never loaded).
 *
 * @return {boolean} False if a full page load is required.
 */
function initFluentForms() {
	const forms = document.querySelectorAll(
		'form.frm-fluent-form[data-form_instance]'
	);
	if ( ! forms.length ) {
		return true;
	}

	const $ = window.jQuery;
	if ( ! $ || typeof window.fluentFormApp !== 'function' ) {
		return false;
	}

	for ( const form of forms ) {
		const instance = form.dataset.form_instance.replace(
			/[^a-zA-Z0-9_-]/g,
			''
		);
		if ( ! window[ `fluent_form_${ instance }` ] ) {
			return false;
		}
	}

	forms.forEach( ( form ) => $( document ).trigger( 'ff_reinit', [ form ] ) );
	return true;
}


/**
 * Close any open overlays before a client-side navigation.
 *
 * The router diffs the new page's markup into the existing DOM, but the
 * core/navigation overlay keeps its open state in context (the server markup
 * is identical, so it's never reset) and leaves `has-modal-open` on <html>.
 * core/navigation's store is locked, so we trigger its own close button,
 * which runs `actions.closeMenuOnClick` and cleans up properly.
 */
function closeOverlays() {
	document
		.querySelectorAll( '.wp-block-navigation__responsive-container.is-menu-open' )
		.forEach( ( container ) => {
			container
				.querySelector(
					'.wp-block-navigation__responsive-container-close, .wp-block-navigation-overlay-close'
				)
				?.click();
		} );

	// Click-to-open submenus. Clicking an expanded toggle runs core's
	// `actions.toggleMenuOnClick`, which clears click/focus/hover state.
	document
		.querySelectorAll(
			'.wp-block-navigation-item.has-child > .wp-block-navigation-submenu__toggle[aria-expanded="true"]'
		)
		.forEach( ( toggle ) => toggle.click() );

	// Submenus can also be opened by focus; moving focus out of the nav runs
	// `actions.handleMenuFocusout` (the same as clicking off the menu).
	const active = document.activeElement;
	if ( active?.closest?.( '.wp-block-navigation' ) ) {
		active.blur();
	}

	// Overlay Button dialogs (native <dialog>); close() fires their onClose.
	document
		.querySelectorAll( 'dialog.wp-block-bones-blocks-overlay-button__dialog[open]' )
		.forEach( ( dialog ) => dialog.close() );

	// Safety net in case nothing above handled it.
	document.documentElement.classList.remove( 'has-modal-open' );
}

/**
 * After a client-side navigation, smoothly scroll to the link's #hash target
 * if it exists on the new page, otherwise to the top. Falls back to an instant
 * jump for visitors who prefer reduced motion.
 *
 * @param {string} hash The clicked link's hash (e.g. "#contact"), or "".
 */
function scrollToNewPage( hash ) {
	const behavior = window.matchMedia( '(prefers-reduced-motion: reduce)' )
		.matches
		? 'auto'
		: 'smooth';

	let target = null;
	if ( hash ) {
		try {
			target = document.getElementById( decodeURIComponent( hash.slice( 1 ) ) );
		} catch {
			target = null;
		}
	}

	if ( target ) {
		target.scrollIntoView( { behavior, block: 'start' } );
	} else {
		window.scrollTo( { top: 0, left: 0, behavior } );
	}
}

// if ( window.location.hostname.indexOf( "localhost" ) === -1 ) {
const { state } = store( 'bones/siteWrapper', {
	state: {
		isLoading: false,
	},
	actions: {
		navigate: withSyncEvent( function* ( event ) {
			const link = event.target.closest( 'a[href]' );
			if (
				! link ||
				event.defaultPrevented ||
				event.button !== 0 ||
				event.metaKey ||
				event.ctrlKey ||
				event.shiftKey ||
				event.altKey ||
				link.target === '_blank' ||
				link.hasAttribute( 'download' ) ||
				link.origin !== window.location.origin ||
				( link.pathname === window.location.pathname && link.hash )
			) {
				return;
			}
			event.preventDefault();
			closeOverlays();
			state.isLoading = true;
			try {
				const { actions } = yield import( '@wordpress/interactivity-router' );
				yield actions.navigate( link.href );
				if ( ! initFluentForms() ) {
					window.location.assign( link.href );
					return;
				}
				scrollToNewPage( link.hash );
			} finally {
				state.isLoading = false;
			}
		} ),
	},
} );
// }