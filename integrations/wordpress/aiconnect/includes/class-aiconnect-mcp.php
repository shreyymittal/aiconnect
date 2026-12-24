<?php
/**
 * The site's MCP server, at /wp-json/aiconnect/v1/mcp: the posts and pages the public can read, as two
 * tools the visitor's model calls, with the price and stock of a WooCommerce product. It speaks MCP over
 * Streamable HTTP without sessions and answers in JSON, so it serves POST only.
 *
 * @package AIConnect
 */

defined( 'ABSPATH' ) || exit;

final class AIConnect_Mcp {

	const NAMESPACE = 'aiconnect/v1';
	const ROUTE     = '/mcp';

	// The protocol versions this server speaks, newest first.
	const PROTOCOL_VERSIONS = array( '2025-11-25', '2025-06-18', '2025-03-26' );

	const MAX_RESULTS = 10;
	// The longest query, in characters. WP_Query drops a search longer than 1,600 bytes and lists the newest posts
	// as if they matched, and 400 characters of at most 4 bytes each stay within it.
	const MAX_QUERY = 400;
	// The length of one part of a post's text, in characters. A longer text comes in parts the model asks for in turn,
	// within the tool calls the SDK allows for one answer.
	const MAX_CONTENT   = 8000;
	const EXCERPT_WORDS = 40;
	// The words of a query a search for any of them reads, the shortest word it keeps, and the characters of a long
	// text's passage around them.
	const MAX_WORDS      = 8;
	const MIN_WORD       = 3;
	const PASSAGE_LENGTH = 400;
	// How far before a word the passage looks for the start of its sentence, and how far around it the passage
	// counts the other words of the query.
	const PASSAGE_LEAD = 200;
	// The start of a block element's tag or of a line break, which separates words once markup is stripped. A
	// space goes before it and wp_strip_all_tags() removes the tag whole, a quoted `>` in its attributes included.
	const BLOCK_TAGS = '/<(?=\/?(?:address|article|aside|blockquote|br|caption|dd|details|div|dl|dt|figcaption|figure|footer|h[1-6]|header|hr|li|main|nav|ol|p|pre|section|summary|table|tbody|td|tfoot|th|thead|tr|ul)\b)/i';

	public static function register_routes(): void {
		register_rest_route(
			self::NAMESPACE,
			self::ROUTE,
			array(
				array(
					'methods'             => 'POST',
					'callback'            => array( self::class, 'handle' ),
					'permission_callback' => '__return_true',
				),
				array(
					'methods'             => 'GET, DELETE',
					'callback'            => array( self::class, 'method_not_allowed' ),
					'permission_callback' => '__return_true',
				),
			)
		);
	}

	public static function method_not_allowed(): WP_REST_Response {
		return new WP_REST_Response( array( 'error' => 'Method not allowed' ), 405, array( 'Allow' => 'POST' ) );
	}

	public static function handle( WP_REST_Request $request ): WP_REST_Response {
		$message = $request->get_json_params();
		$valid   = is_array( $message ) && '2.0' === ( $message['jsonrpc'] ?? null ) && is_string( $message['method'] ?? null );
		if ( ! $valid ) {
			return self::error( null, -32600, 'Invalid request', 400 );
		}
		// A notification, such as notifications/initialized, expects no answer.
		if ( ! array_key_exists( 'id', $message ) ) {
			return new WP_REST_Response( null, 202 );
		}
		$params = is_array( $message['params'] ?? null ) ? $message['params'] : array();
		switch ( $message['method'] ) {
			case 'initialize':
				return self::result( $message['id'], self::initialize( $params ) );
			case 'ping':
				return self::result( $message['id'], new stdClass() );
			case 'tools/list':
				return self::result( $message['id'], array( 'tools' => self::tools() ) );
			case 'tools/call':
				return self::result( $message['id'], self::call( $params ) );
			default:
				return self::error( $message['id'], -32601, 'Method not found', 200 );
		}
	}

	private static function initialize( array $params ): array {
		$asked = $params['protocolVersion'] ?? '';
		return array(
			'protocolVersion' => in_array( $asked, self::PROTOCOL_VERSIONS, true ) ? $asked : self::PROTOCOL_VERSIONS[0],
			'capabilities'    => array( 'tools' => new stdClass() ),
			'serverInfo'      => array(
				'name'    => 'aiconnect-wordpress',
				'version' => AICONNECT_VERSION,
			),
		);
	}

	private static function tools(): array {
		return array(
			array(
				'name'        => 'search_posts',
				'description' => sprintf(
					'Search the posts and pages of this site. Returns each match with its id, title, address, date and excerpt, those with every word first, then those with the most of them. A text longer than %s characters also gives passage, the part where the words appear, and passage_start, the start to give get_post to read from there. Use get_post with an id to read one in full.',
					number_format( self::MAX_CONTENT )
				),
				'inputSchema' => array(
					'type'       => 'object',
					'properties' => array(
						'query' => array(
							'type'        => 'string',
							'maxLength'   => self::MAX_QUERY,
							'description' => 'The words to search for, such as a topic or a product name.',
						),
						'limit' => array(
							'type'        => 'integer',
							'minimum'     => 1,
							'maximum'     => self::MAX_RESULTS,
							'description' => 'How many matches to return. Defaults to 5.',
						),
					),
					'required'   => array( 'query' ),
				),
			),
			array(
				'name'        => 'get_post',
				'description' => sprintf(
					'Read one post or page of this site in full, by the id search_posts returned. A text longer than %s characters comes in parts: the result then gives the length of the whole text and, until the last part, next_start, the start to give to read on.',
					number_format( self::MAX_CONTENT )
				),
				'inputSchema' => array(
					'type'       => 'object',
					'properties' => array(
						'id'    => array(
							'type'        => 'integer',
							'minimum'     => 1,
							'maximum'     => PHP_INT_MAX,
							'description' => 'The id of the post or page.',
						),
						'start' => array(
							'type'        => 'integer',
							'minimum'     => 0,
							'maximum'     => PHP_INT_MAX,
							'description' => 'Where to start reading, in characters: the next_start of the previous part. Defaults to 0.',
						),
					),
					'required'   => array( 'id' ),
				),
			),
		);
	}

	private static function call( array $params ): array {
		$arguments = is_array( $params['arguments'] ?? null ) ? $params['arguments'] : array();
		switch ( $params['name'] ?? '' ) {
			case 'search_posts':
				return self::search_posts( $arguments );
			case 'get_post':
				return self::get_post( $arguments );
			default:
				return self::tool_error( 'Unknown tool.' );
		}
	}

	private static function search_posts( array $arguments ): array {
		// The arguments come from the caller, so their types are the caller's to get wrong: a query that is
		// not a string is refused, since casting an array to a string warns and searches for "Array", and a
		// limit that is not a whole number is refused rather than cast.
		$query = $arguments['query'] ?? '';
		if ( ! is_string( $query ) || '' === trim( $query ) ) {
			return self::tool_error( 'Give the words to search for in query.' );
		}
		$query = trim( $query );
		if ( mb_strlen( $query ) > self::MAX_QUERY ) {
			return self::tool_error( sprintf( 'Give a query of %d characters at most.', self::MAX_QUERY ) );
		}
		$limit = self::whole_number( $arguments['limit'] ?? 5 );
		if ( null === $limit ) {
			return self::tool_error( 'Give limit as a whole number of matches to return.' );
		}
		$limit   = max( 1, min( self::MAX_RESULTS, $limit ) );
		$found   = fn( WP_Post $post ) => self::found_entry( $post, $query );
		$entries = self::read_posts(
			array(
				's'              => $query,
				'posts_per_page' => $limit,
			),
			$found
		);
		if ( ! $entries ) {
			$entries = self::any_word_matches( $query, $limit, $found );
		}
		if ( ! $entries ) {
			return self::text( sprintf( 'No post or page matches "%s". Try other words.', $query ) );
		}
		return self::text( self::json( $entries ) );
	}

	/**
	 * The posts that hold some of the query's words when none holds them all, those with the most first. WordPress
	 * finds a post only when it holds every word, so on 18 December 2026 "classes cancellation refund" found nothing
	 * on a page that says "Cancel up to 48 hours before a class for a full refund", and the visitor's model answered
	 * that the site has no refund policy.
	 *
	 * @param string   $query The visitor's model's query.
	 * @param int      $limit How many matches to return.
	 * @param callable $read  Turns the loop's current post into the tool's entry.
	 */
	private static function any_word_matches( string $query, int $limit, callable $read ): array {
		$words = self::query_words( $query );
		if ( count( $words ) < 2 ) {
			return array();
		}
		$held = array();
		foreach ( $words as $word ) {
			foreach ( self::post_ids( $word ) as $id ) {
				$held[ $id ] = ( $held[ $id ] ?? 0 ) + 1;
			}
		}
		// arsort() keeps the order WordPress gave the posts that hold as many words.
		arsort( $held );
		$ids = array_slice( array_keys( $held ), 0, $limit );
		if ( ! $ids ) {
			return array();
		}
		return self::read_posts(
			array(
				'post__in'       => $ids,
				'orderby'        => 'post__in',
				'posts_per_page' => count( $ids ),
			),
			$read
		);
	}

	/**
	 * The query's words a search for any of them reads: lower case, each once, of MIN_WORD characters or more, at
	 * most MAX_WORDS.
	 *
	 * @param string $query The visitor's model's query.
	 */
	private static function query_words( string $query ): array {
		$words = preg_split( '/[^\p{L}\p{N}]+/u', mb_strtolower( $query ), -1, PREG_SPLIT_NO_EMPTY );
		$kept  = array_filter(
			array_unique( false === $words ? array() : $words ),
			fn( string $word ) => mb_strlen( $word ) >= self::MIN_WORD
		);
		return array_slice( array_values( $kept ), 0, self::MAX_WORDS );
	}

	/**
	 * The ids of the posts that hold one word, among those any visitor can reach.
	 *
	 * @param string $word One word of the query.
	 */
	private static function post_ids( string $word ): array {
		return ( new WP_Query(
			self::reachable(
				array(
					's'              => $word,
					'posts_per_page' => self::MAX_RESULTS,
					'fields'         => 'ids',
				)
			)
		) )->posts;
	}

	private static function get_post( array $arguments ): array {
		// An id that is not a whole number names no post, and a start that is not one is refused.
		$id    = self::whole_number( $arguments['id'] ?? 0 ) ?? 0;
		$start = self::whole_number( $arguments['start'] ?? 0 );
		if ( null === $start ) {
			return self::tool_error( 'Give start as a whole number of characters.' );
		}
		$start = max( 0, $start );
		$read  = fn( WP_Post $post ) => self::full_entry( $post, $start );
		// WP_Query reads a p of 0 as no id at all, which would match every post.
		$entries = $id > 0 ? self::read_posts( array( 'p' => $id ), $read ) : array();
		if ( ! $entries ) {
			return self::tool_error( 'No published post or page has this id.' );
		}
		if ( '' === $entries[0]['content'] && $start > 0 ) {
			return self::tool_error( sprintf( 'This text has %d characters. Give a start below it.', $entries[0]['length'] ) );
		}
		return self::text( self::json( $entries[0] ) );
	}

	/**
	 * The whole number an argument gives, as JSON Schema reads an integer: an int, a number with no fractional
	 * part such as 5.0, which json_decode() reads as a float, or a string of digits. Null for anything else,
	 * which a cast would turn into a number the caller never gave: true and a non-empty array into 1, 1.9 into 1.
	 *
	 * @param mixed $value The argument.
	 */
	private static function whole_number( $value ): ?int {
		if ( is_string( $value ) && ctype_digit( $value ) ) {
			return (int) $value;
		}
		if ( is_float( $value ) && floor( $value ) === $value && abs( $value ) < PHP_INT_MAX ) {
			return (int) $value;
		}
		return is_int( $value ) ? $value : null;
	}

	/**
	 * Reads the posts a query finds among those any visitor can reach: published, without a password, of a public
	 * post type. Each post is read inside the loop, so the filters of the query, of the content and of the
	 * excerpt run as on the post's own page, and a membership or paywall plugin hides from the tools what it
	 * hides from a visitor who is not signed in.
	 *
	 * @param array    $query The query's own arguments.
	 * @param callable $read  Turns the loop's current post into the tool's entry.
	 */
	private static function read_posts( array $query, callable $read ): array {
		$posts   = new WP_Query( self::reachable( $query ) );
		$entries = array();
		while ( $posts->have_posts() ) {
			$posts->the_post();
			$entries[] = $read( get_post() );
		}
		wp_reset_postdata();
		return $entries;
	}

	/**
	 * A query's own arguments, kept to the posts any visitor can reach: published, without a password, of a public
	 * post type.
	 *
	 * @param array $query The query's own arguments.
	 */
	private static function reachable( array $query ): array {
		return $query + array(
			'post_type'           => self::public_types(),
			'post_status'         => 'publish',
			'has_password'        => false,
			'ignore_sticky_posts' => true,
			'no_found_rows'       => true,
		);
	}

	private static function public_types(): array {
		return array_values( array_diff( get_post_types( array( 'public' => true ) ), array( 'attachment' ) ) );
	}

	private static function summary( WP_Post $post ): array {
		return array(
			'id'      => $post->ID,
			'title'   => wp_specialchars_decode( get_the_title( $post ), ENT_QUOTES ),
			'url'     => get_permalink( $post ),
			'date'    => get_post_time( 'Y-m-d', true, $post ),
			'excerpt' => wp_trim_words( self::plain_text( self::shown_excerpt( $post ) ), self::EXCERPT_WORDS, '…' ),
		) + AIConnect_WooCommerce::product_fields( $post );
	}

	/**
	 * The post with the part of its text that begins at start. A text that does not fit in one part gives its whole
	 * length, and until the last part next_start and a note that says in words where the next part starts. On
	 * 18 December 2026 a model given only length and next_start read the first 8,000 characters of a page of 11,767,
	 * answered that the page had no refund policy and never read the part that held it. The note and the numbers
	 * come before the text, so the model reads that the text goes on before it reads the text.
	 *
	 * @param WP_Post $post  The loop's current post.
	 * @param int     $start Where the part begins, in characters.
	 */
	private static function full_entry( WP_Post $post, int $start ): array {
		$content = self::plain_text( self::shown_content( $post ) );
		$length  = mb_strlen( $content );
		$entry   = self::summary( $post );
		if ( $start > 0 || $length > self::MAX_CONTENT ) {
			$entry['length'] = $length;
		}
		$end = min( $length, $start + self::MAX_CONTENT );
		if ( $end < $length ) {
			$entry['next_start'] = $end;
			$entry['note']       = sprintf(
				'This part holds characters %1$d to %2$d of %3$d. The text goes on: call get_post with id %4$d and start %2$d to read the next part before you answer from this text.',
				$start,
				$end,
				$length,
				$post->ID
			);
		}
		return $entry + array( 'content' => mb_substr( $content, $start, self::MAX_CONTENT ) );
	}

	/**
	 * A search's match: the post's summary and, for a text longer than one part of get_post, the passage where the
	 * query's words appear and where it starts, so the model reads the answer of a long page wherever it sits.
	 *
	 * @param WP_Post $post  The loop's current post.
	 * @param string  $query The visitor's model's query.
	 */
	private static function found_entry( WP_Post $post, string $query ): array {
		$entry   = self::summary( $post );
		$content = self::plain_text( self::shown_content( $post ) );
		if ( mb_strlen( $content ) <= self::MAX_CONTENT ) {
			return $entry;
		}
		$start = self::passage_start( $content, self::query_words( $query ) );
		if ( null === $start ) {
			return $entry;
		}
		return $entry + array(
			'passage'       => mb_substr( $content, $start, self::PASSAGE_LENGTH ),
			'passage_start' => $start,
		);
	}

	/**
	 * Where the passage of a long text begins: at the start of the sentence that holds a word of the query, the one
	 * with the most of the query's other words around it, the first of those. Null when the text holds none of them.
	 *
	 * @param string $content The post's text.
	 * @param array  $words   The query's words.
	 */
	private static function passage_start( string $content, array $words ): ?int {
		$best = null;
		$most = 0;
		foreach ( $words as $word ) {
			$at = mb_stripos( $content, $word );
			if ( false === $at ) {
				continue;
			}
			$around = mb_substr( $content, max( 0, $at - self::PASSAGE_LEAD ), 2 * self::PASSAGE_LEAD );
			$count  = count( array_filter( $words, fn( string $other ) => false !== mb_stripos( $around, $other ) ) );
			if ( $count > $most || ( $count === $most && $at < $best ) ) {
				$best = $at;
				$most = $count;
			}
		}
		if ( null === $best ) {
			return null;
		}
		$lead   = max( 0, $best - self::PASSAGE_LEAD );
		$before = mb_substr( $content, $lead, $best - $lead );
		$ends   = preg_match_all( '/[.!?]\s/u', $before, $found, PREG_OFFSET_CAPTURE );
		if ( ! $ends ) {
			return $lead;
		}
		$last = end( $found[0] );
		return $lead + mb_strlen( substr( $before, 0, $last[1] ) ) + 2;
	}

	/**
	 * The post's whole content as its page shows it, every page of a paged post included, as the REST API's
	 * posts endpoint renders it.
	 *
	 * @param WP_Post $post The loop's current post.
	 */
	private static function shown_content( WP_Post $post ): string {
		// phpcs:ignore WordPress.NamingConventions.PrefixAllGlobals.NonPrefixedHooknameFound -- WordPress's own filter.
		return apply_filters( 'the_content', $post->post_content );
	}

	/**
	 * The excerpt as the_excerpt() shows it: the one the author wrote, or the start of the shown content.
	 *
	 * @param WP_Post $post The loop's current post.
	 */
	private static function shown_excerpt( WP_Post $post ): string {
		// phpcs:ignore WordPress.NamingConventions.PrefixAllGlobals.NonPrefixedHooknameFound -- WordPress's own filter.
		return apply_filters( 'the_excerpt', get_the_excerpt( $post ) );
	}

	/**
	 * The text of a post without its markup, block comments or shortcodes.
	 *
	 * @param string $html The post's content or excerpt.
	 */
	private static function plain_text( string $html ): string {
		$clean   = strip_shortcodes( $html );
		$spaced  = preg_replace( self::BLOCK_TAGS, ' <', $clean ) ?? $clean;
		$decoded = html_entity_decode( wp_strip_all_tags( $spaced ), ENT_QUOTES | ENT_HTML5, 'UTF-8' );
		return trim( preg_replace( '/\s+/u', ' ', $decoded ) ?? $decoded );
	}

	private static function json( array $value ): string {
		return wp_json_encode( $value, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES );
	}

	private static function text( string $text ): array {
		return array(
			'content' => array(
				array(
					'type' => 'text',
					'text' => $text,
				),
			),
		);
	}

	private static function tool_error( string $message ): array {
		return self::text( $message ) + array( 'isError' => true );
	}

	private static function result( $id, $result ): WP_REST_Response {
		return new WP_REST_Response(
			array(
				'jsonrpc' => '2.0',
				'id'      => $id,
				'result'  => $result,
			)
		);
	}

	/**
	 * A message that is not JSON-RPC answers 400; a request the server cannot serve gets its error in a 200.
	 *
	 * @param mixed  $id      The request's id, or null when it has none.
	 * @param int    $code    The JSON-RPC error code.
	 * @param string $message The error's message.
	 * @param int    $status  The HTTP status.
	 */
	private static function error( $id, int $code, string $message, int $status ): WP_REST_Response {
		$error = array(
			'jsonrpc' => '2.0',
			'id'      => $id,
			'error'   => array(
				'code'    => $code,
				'message' => $message,
			),
		);
		return new WP_REST_Response( $error, $status );
	}
}
